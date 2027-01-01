import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ReviewSource, Scopes } from "../model/types.ts";
import { keyOf, reading, repositoryOf, snapshot, storeOf } from "./store.ts";

/** `GNEISS_CACHE`: another place, to try things without touching the real reviews. */
export const CACHE = process.env.GNEISS_CACHE ?? join(homedir(), ".cache", "gneiss");

export function run(cmd: string, args: string[], cwd?: string, env?: Record<string, string>): Promise<string> {
	return new Promise((resolve, reject) => {
		const options = { cwd, maxBuffer: 1 << 30, timeout: 180_000, env: { ...process.env, ...env } };
		execFile(cmd, args, options, (error, stdout, stderr) => {
			if (error) reject(new Error(`${cmd} ${args.slice(0, 3).join(" ")}: ${stderr.trim() || error.message}`));
			else resolve(stdout);
		});
	});
}

export const git = (repo: string, ...args: string[]) => run("git", ["-c", "core.quotepath=off", ...args], repo);

/** A program that is given something to read, and what it answers as bytes. */
export function piped(
	cmd: string,
	args: string[],
	{
		cwd,
		env,
		input,
		fine = [0],
	}: { cwd: string; env?: Record<string, string>; input?: string | Buffer; fine?: number[] },
): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, timeout: 180_000 });
		const out: Buffer[] = [];
		let err = "";
		child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => (err += chunk));
		// It may stop reading before we stop writing, and says why by itself.
		child.stdin.on("error", () => {});
		child.on("error", reject);
		child.on("close", (code) =>
			code !== null && fine.includes(code)
				? resolve(Buffer.concat(out))
				: reject(new Error(`${cmd} ${args.slice(0, 4).join(" ")}: ${err.trim() || `ended with ${code}`}`)),
		);
		child.stdin.end(input ?? "");
	});
}

export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

type Found = Omit<ReviewSource, "store" | "repoKey" | "missing"> & Pick<ReviewSource, "missing">;

/**
 * What to review, from what a person would type: nothing (the branch with its uncommitted work, or the last commit when
 * there is neither), `uncommitted`, a commit, `a..b`, a pull request's address and maybe one of its commits, or `whole`
 * and maybe `:commit` for all of the code as it is.
 */
export async function resolveSource(repo: string, spec: string): Promise<ReviewSource> {
	const pr = spec.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)\S*(?:\s+([0-9a-f]{7,64}))?/);
	if (pr) return pullRequest(pr[1]!, pr[2]!, pr[3]);

	repo = (await git(repo, "rev-parse", "--show-toplevel")).trim();
	const name = await repositoryOf(repo);
	const store = await storeOf(repo, name);
	const made = (found: Omit<Found, "repo">): ReviewSource => ({ ...found, repo, store, repoKey: keyOf(name) });
	const placeOf = (what: string) => keyOf("place", name, what);
	/** As 0.1 named a place. */
	const was = (...names: string[]) => [...new Set(names.map((n) => keyOf(repo, n)))];
	const all = { kind: "all" } as const;

	if (/^whole(:|$)/.test(spec)) {
		const head = await commit(repo, spec.slice(6) || "HEAD");
		const label = `${repo.split("/").at(-1)} at ${head.slice(0, 9)}`;
		const description =
			"This is not a change. It is all of the code as it stands: where something is called new or added, read that it is there.";
		return made({
			kind: "whole",
			base: EMPTY_TREE,
			head,
			tree: head,
			label,
			description,
			scope: all,
			place: placeOf("whole"),
			was: was(label),
		});
	}
	const on = (await git(repo, "symbolic-ref", "--short", "--quiet", "HEAD").catch(() => "")).trim();
	// Without a branch the folder is what tells one piece of work from another.
	const here = placeOf(on ? `branch ${on}` : `folder ${repo}`);
	const before = on ? was(on) : was("HEAD", "HEAD, uncommitted");
	if (spec.includes("..")) {
		const [a, b] = spec.split(/\.{2,3}/);
		const head = await commit(repo, b || "HEAD");
		const base = spec.includes("...") ? (await git(repo, "merge-base", a!, head)).trim() : await commit(repo, a!);
		// A branch against where it left another is that branch's review, however it was asked for.
		const local = spec.includes("...") && b && (await branchNamed(repo, b)) ? b : undefined;
		return made({
			kind: "range",
			base,
			head,
			tree: head,
			label: spec,
			description: await said(repo, `${base}..${head}`),
			scope: all,
			place: placeOf(local ? `branch ${local}` : `range ${spec}`),
			was: local ? was(spec, local) : was(spec),
		});
	}

	const label = on || "HEAD";
	const head = await commit(repo, "HEAD").catch(() => null);
	const now = await snapshot(repo, store);
	const clean = head ? (await git(repo, "rev-parse", `${head}^{tree}`)).trim() : EMPTY_TREE;
	// Left out of the snapshot is uncommitted too: better said with nothing to show than not said.
	const dirty = now.tree !== clean || (!head && now.missing.length > 0);
	if (!head && !dirty) throw new Error("There is nothing in this repository yet.");
	const missing = now.missing.length ? { missing: now.missing } : {};
	const start = head ? await startOf(repo, head, on) : EMPTY_TREE;
	const commits = head && start !== head ? await commitsOf(repo, start, head) : [];
	const scopes = { all: "", uncommitted: dirty, commits };
	const shared = { ...missing, label, ...(on ? { branch: on } : {}), place: here, was: before, scopes };
	const uncommitted = {
		...shared,
		was: [] as string[],
		kind: "working" as const,
		base: head ?? EMPTY_TREE,
		head: null,
		tree: now.tree,
		// What `git branch --edit-description` keeps: why, for work that has no commit message yet.
		description: await git(repo, "config", `branch.${label}.description`).catch(() => ""),
	};

	if (spec === "uncommitted") return made({ ...uncommitted, scope: { kind: "uncommitted" } });
	if (spec) {
		const one = await commit(repo, spec);
		const title = (await git(repo, "log", "-1", "--format=%s", one)).trim();
		const found = {
			kind: "range" as const,
			base: await parentOf(repo, one),
			head: one,
			tree: one,
			description: await git(repo, "log", "-1", "--format=%s%n%n%b", one),
		};
		const short = one.slice(0, 9);
		// One of this branch's: its notes and read marks are the branch's.
		if (commits.some((c) => c.commit === one))
			return made({
				...shared,
				...found,
				// What 0.1 had of the branch comes along when all of it is opened: read marks are matched with that.
				was: was(short),
				scope: { kind: "commit", commit: one, title },
			});
		return made({ ...found, label: short, scope: all, place: placeOf(`commit ${one}`), was: was(short) });
	}
	if (!dirty && start === head) {
		// Nothing is under way: the last commit is what there is to look at.
		const base = await parentOf(repo, head!);
		const description = await git(repo, "log", "-1", "--format=%s%n%n%b", head!);
		return made({
			...shared,
			kind: "range",
			base,
			head,
			tree: head!,
			description,
			scope: all,
			was: [...before, ...was(head!.slice(0, 9))],
		});
	}
	if (!dirty)
		return made({
			...shared,
			kind: "range",
			base: start,
			head,
			tree: head!,
			description: await said(repo, `${start}..${head}`),
			scope: all,
		});
	const written = head && start !== head ? await said(repo, `${start}..${head}`) : "";
	return made({
		...uncommitted,
		was: before,
		base: start,
		description: [uncommitted.description, written].filter((t) => t.trim()).join("\n"),
		scope: all,
	});
}

const commit = async (repo: string, rev: string) =>
	(
		await git(repo, "rev-parse", "--verify", "--quiet", `${rev}^{commit}`).catch(() => {
			throw new Error(`There is no commit "${rev}" here.`);
		})
	).trim();
const said = (repo: string, range: string) => git(repo, "log", "--format=- %s%n%b", "-40", range);
const branchNamed = (repo: string, name: string) =>
	git(repo, "show-ref", "--verify", "--quiet", `refs/heads/${name}`).then(
		() => true,
		() => false,
	);
/** What a commit is a change of. In a shallow clone the parent may be missing, and then it is not shown as all new. */
async function parentOf(repo: string, one: string): Promise<string> {
	const parents = (await git(repo, "log", "-1", "--format=%P", one)).trim();
	const real = (await git(repo, "cat-file", "-p", one)).match(/^parent ([0-9a-f]+)$/m);
	if (!parents && real)
		throw new Error(`The commit before ${one.slice(0, 9)} is not in this shallow clone. Run git fetch --deepen=50.`);
	return parents ? parents.split(" ")[0]! : EMPTY_TREE;
}

/** Where the work left the main branch: the nearest place any name for it gives, the branch itself left out. */
async function startOf(repo: string, head: string, on: string): Promise<string> {
	const remote = (await git(repo, "symbolic-ref", "--short", "--quiet", "refs/remotes/origin/HEAD").catch(() => ""))
		.trim()
		.replace(/^origin\//, "");
	const trunks = [...new Set([remote, "main", "master"])].filter(Boolean);
	let best = head;
	let apart = false;
	for (const name of ["origin/HEAD", ...trunks.flatMap((t) => [`origin/${t}`, ...(t === on ? [] : [t])])]) {
		const trunk = (await git(repo, "rev-parse", "--verify", "--quiet", `${name}^{commit}`).catch(() => "")).trim();
		if (!trunk) continue;
		const base = (await git(repo, "merge-base", trunk, head).catch(() => "")).trim();
		// One that has all of this already says nothing of where it began; another name may.
		if (!base) apart = true;
		if (!base || base === head || base === best) continue;
		if (best === head || (await isBefore(repo, best, base))) best = base;
	}
	if (best === head && apart && (await git(repo, "rev-parse", "--is-shallow-repository")).trim() === "true")
		throw new Error("This shallow clone ends before the branch began. Run git fetch --unshallow.");
	return best;
}
const isBefore = (repo: string, a: string, b: string) =>
	git(repo, "merge-base", "--is-ancestor", a, b).then(
		() => true,
		() => false,
	);

async function commitsOf(
	repo: string,
	base: string,
	head: string,
	spec = (c: string) => c,
): Promise<Scopes["commits"]> {
	const log = await git(repo, "log", "--no-merges", "-200", "--format=%H%x00%ct%x00%s", `${base}..${head}`);
	return log
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const [commit, at, title] = line.split("\0") as [string, string, string];
			return { spec: spec(commit), commit, title, at: Number(at) * 1000 };
		});
}

/** A pull request is read from a clone of our own, without blobs: nobody's checkout is touched, and big repos are quick. */
async function pullRequest(name: string, number: string, only?: string): Promise<ReviewSource> {
	const fields = "title,body,url,baseRefOid,headRefOid,headRefName,isCrossRepository";
	const view = JSON.parse(await run("gh", ["pr", "view", number, "-R", name, "--json", fields]));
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
	const known = `github.com/${name.toLowerCase()}`;
	const commits = await commitsOf(repo, base, head, (c) => `${view.url} ${c}`);
	const one = only ? await commit(repo, only) : undefined;
	const title = one && (await git(repo, "log", "-1", "--format=%s", one)).trim();
	return {
		kind: "pr",
		repo,
		store: await storeOf(repo, known),
		repoKey: keyOf(known),
		base: one ? await parentOf(repo, one) : base,
		head: one ?? head,
		tree: one ?? head,
		label: `${name}#${number}`,
		// From a branch of the same repository it is that branch's review: notes from before it was opened stay with it.
		place: keyOf("place", known, view.isCrossRepository ? `pull ${number}` : `branch ${view.headRefName}`),
		was: [keyOf(repo, `${name}#${number}`)],
		scope: one ? { kind: "commit", commit: one, title: title! } : { kind: "all" },
		scopes: { all: view.url, uncommitted: false, commits },
		description: one ? await git(repo, "log", "-1", "--format=%s%n%n%b", one) : `${view.title}\n\n${view.body}`,
		url: view.url,
	};
}

/** The names a patch is read by, whatever the person's own git settings are. */
const PLAIN = ["--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--full-index"];

/** The whole change as one patch. New files of a working tree are in it, as they are in its snapshot. */
export const readPatch = (source: ReviewSource): Promise<string> => patchBetween(source, source.base, source.tree);
export const patchBetween = (
	{ repo, store }: Pick<ReviewSource, "repo" | "store">,
	from: string,
	to: string,
	renames = "-M",
) => run("git", ["-c", "core.quotepath=off", "diff", ...PLAIN, renames, "--patch", from, to], repo, reading(store));

export interface RawChange {
	/** As `FileChange.old` and `now`. */
	old: string;
	now: string;
	path: string;
	oldPath?: string;
}
/** The files of a change with their real names and contents, in the order the patch has them. */
export async function readRaw(
	{ repo, store }: Pick<ReviewSource, "repo" | "store">,
	from: string,
	to: string,
	renames = "-M",
): Promise<RawChange[]> {
	const text = await run("git", ["diff", "--raw", "-z", "--no-abbrev", renames, from, to], repo, reading(store));
	const bits = text.split("\0");
	const content = (mode: string, id: string) => (/^0+$/.test(id) ? "0" : mode === "100644" ? id : `${id}:${mode}`);
	const out: RawChange[] = [];
	for (let i = 0; i < bits.length - 1; ) {
		const [oldMode, mode, old, now, status] = bits[i++]!.slice(1).split(" ") as [
			string,
			string,
			string,
			string,
			string,
		];
		const path = bits[i++]!;
		const row = { old: content(oldMode, old), now: content(mode, now) };
		out.push(/^[RC]/.test(status) ? { ...row, oldPath: path, path: bits[i++]! } : { ...row, path });
	}
	return out;
}

/** Many files of one commit or tree through one git process. */
export async function readFiles(
	{ repo, store }: Pick<ReviewSource, "repo" | "store">,
	rev: string,
	paths: string[],
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	// A name with a line break can't be asked for this way.
	paths = paths.filter((path) => !path.includes("\n"));
	if (paths.length === 0) return out;
	const all = await piped("git", ["cat-file", "--batch"], {
		cwd: repo,
		env: reading(store),
		input: paths.map((path) => `${rev}:${path}\n`).join(""),
	});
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
