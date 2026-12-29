import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ReviewSource } from "../model/types.ts";

/** `GNEISS_CACHE`: another place, to try things without touching the real reviews. */
export const CACHE = process.env.GNEISS_CACHE ?? join(homedir(), ".cache", "gneiss");

export function run(cmd: string, args: string[], cwd?: string): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(cmd, args, { cwd, maxBuffer: 1 << 30, timeout: 180_000 }, (error, stdout, stderr) => {
			if (error) reject(new Error(`${cmd} ${args.slice(0, 3).join(" ")}: ${stderr.trim() || error.message}`));
			else resolve(stdout);
		});
	});
}

export const git = (repo: string, ...args: string[]) => run("git", ["-c", "core.quotepath=off", ...args], repo);

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/**
 * What to review, from what a person would type: nothing (uncommitted work, or the branch when there is none), a
 * commit, `a..b`, a pull request's address, or `whole` and maybe `:commit` for all of the code as it is.
 */
export async function resolveSource(repo: string, spec: string): Promise<ReviewSource> {
	const pr = spec.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/);
	if (pr) return pullRequest(pr[1]!, pr[2]!);

	repo = (await git(repo, "rev-parse", "--show-toplevel")).trim();
	if (/^whole(:|$)/.test(spec)) {
		const head = await commit(repo, spec.slice(6) || "HEAD");
		const description =
			"This is not a change. It is all of the code as it stands: where something is called new or added, read that it is there.";
		return {
			kind: "whole",
			repo,
			base: EMPTY_TREE,
			head,
			label: `${repo.split("/").at(-1)} at ${head.slice(0, 9)}`,
			description,
		};
	}
	if (spec.includes("..")) {
		const [a, b] = spec.split(/\.{2,3}/);
		const head = await commit(repo, b || "HEAD");
		const base = spec.includes("...") ? (await git(repo, "merge-base", a!, head)).trim() : await commit(repo, a!);
		const description = await git(repo, "log", "--format=- %s%n%b", "-40", `${base}..${head}`);
		return { kind: "range", repo, base, head, label: spec, description };
	}
	if (spec) {
		const head = await commit(repo, spec);
		const base = await commit(repo, `${head}^`).catch(() => EMPTY_TREE);
		const description = await git(repo, "log", "-1", "--format=%s%n%n%b", head);
		return { kind: "range", repo, base, head, label: head.slice(0, 9), description };
	}
	const name = (await git(repo, "symbolic-ref", "--short", "--quiet", "HEAD").catch(() => "")).trim();
	const branch = name || "HEAD";
	const on = name ? { branch: name } : {};
	const dirty = (await git(repo, "status", "--porcelain")).trim() !== "";
	if (dirty) {
		const base = await commit(repo, "HEAD").catch(() => EMPTY_TREE);
		// What `git branch --edit-description` keeps: why, for work that has no commit message yet.
		const description = await git(repo, "config", `branch.${branch}.description`).catch(() => "");
		return { kind: "working", repo, base, head: null, label: `${branch}, uncommitted`, ...on, description };
	}
	const head = await commit(repo, "HEAD").catch(() => {
		throw new Error("There is nothing in this repository yet.");
	});
	const trunk = await commit(repo, "origin/HEAD")
		.catch(() => commit(repo, "main"))
		.catch(() => commit(repo, "master"))
		.catch(() => head);
	const base = (await git(repo, "merge-base", trunk, head)).trim();
	if (base === head) return { ...(await resolveSource(repo, "HEAD")), ...on };
	const description = await git(repo, "log", "--format=- %s%n%b", "-40", `${base}..${head}`);
	return { kind: "range", repo, base, head, label: branch, ...on, description };
}

const commit = async (repo: string, rev: string) =>
	(await git(repo, "rev-parse", "--verify", "--quiet", `${rev}^{commit}`)).trim();

/** A pull request is read from a clone of our own, without blobs: nobody's checkout is touched, and big repos are quick. */
async function pullRequest(name: string, number: string): Promise<ReviewSource> {
	const view = JSON.parse(
		await run("gh", ["pr", "view", number, "-R", name, "--json", "title,body,url,baseRefOid,headRefOid"]),
	);
	const repo = join(CACHE, "repos", name);
	if (!existsSync(repo)) {
		await mkdir(join(repo, ".."), { recursive: true });
		// Whole or not there: one that failed half way is not taken for a clone the next time.
		const half = `${repo}.${process.pid}`;
		await run("gh", ["repo", "clone", name, half, "--", "--bare", "--filter=blob:none", "--single-branch"]);
		await rename(half, repo).catch((error) => {
			if (!existsSync(repo)) throw error;
			return rm(half, { recursive: true, force: true });
		});
	}
	// Both by commit: the branches of an old one may be gone, and its base has moved on since.
	const head = view.headRefOid as string;
	await git(repo, "fetch", "-q", "--filter=blob:none", "origin", view.baseRefOid, `pull/${number}/head`);
	const base = (await git(repo, "merge-base", view.baseRefOid, head)).trim();
	return {
		kind: "pr",
		repo,
		base,
		head,
		label: `${name}#${number}`,
		description: `${view.title}\n\n${view.body}`,
		url: view.url,
	};
}

/** The names a patch is read by, whatever the person's own git settings are. */
const PLAIN = ["--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--full-index"];

/** The whole change as one patch. New files of a working tree are in it, without touching the index. */
export async function readPatch(source: ReviewSource): Promise<string> {
	const flags = ["diff", ...PLAIN, "-M", "--patch"];
	if (source.head) return git(source.repo, ...flags, source.base, source.head);
	const tracked = await git(source.repo, ...flags, source.base);
	const fresh = (await git(source.repo, "ls-files", "--others", "--exclude-standard", "-z"))
		.split("\0")
		.filter(Boolean);
	const patches: string[] = [];
	const next = fresh.entries();
	// A few at a time: a folder may hold thousands that git was never told about.
	await Promise.all(
		Array.from({ length: 16 }, async () => {
			for (const [i, path] of next) patches[i] = await asNew(source.repo, path);
		}),
	);
	return tracked + patches.join("");
}

function asNew(repo: string, path: string): Promise<string> {
	return new Promise((resolve, reject) => {
		// After `--` a name is a name: one like `--output=…` would have git write to that file.
		execFile(
			"git",
			["-c", "core.quotepath=off", "diff", ...PLAIN, "--no-index", "--", "/dev/null", path],
			{ cwd: repo, maxBuffer: 1 << 28 },
			(error, stdout, stderr) =>
				// It exits with 1 when there is a difference, which there always is.
				error && error.code !== 1
					? reject(new Error(`git diff ${path}: ${stderr.trim() || error.message}`))
					: resolve(stdout),
		);
	});
}

/** Many files of one commit through one git process. `null` reads the working tree. */
export async function readFiles(repo: string, rev: string | null, paths: string[]): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	if (paths.length === 0) return out;
	if (rev === null) {
		await Promise.all(
			paths.map(async (path) => {
				const text = await readFile(join(repo, path), "utf8").catch(() => null);
				if (text !== null) out.set(path, text);
			}),
		);
		return out;
	}
	const child = spawn("git", ["cat-file", "--batch"], { cwd: repo });
	const chunks: Buffer[] = [];
	child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
	child.stdin.end(paths.map((path) => `${rev}:${path}\n`).join(""));
	await new Promise<void>((resolve, reject) => {
		child.on("error", reject);
		child.on("close", () => resolve());
	});
	const all = Buffer.concat(chunks);
	let at = 0;
	for (const path of paths) {
		const eol = all.indexOf(10, at);
		const header = all.toString("utf8", at, eol);
		at = eol + 1;
		if (header.endsWith(" missing")) continue;
		const size = Number(header.slice(header.lastIndexOf(" ") + 1));
		out.set(path, all.toString("utf8", at, at + size));
		at += size + 1;
	}
	return out;
}
