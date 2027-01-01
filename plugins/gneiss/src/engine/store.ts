// Gneiss's own folder of git objects for a repository, on the machine the repository is on: what people read, and the
// working tree as it was looked at. The repository itself is only ever read.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, existsSync } from "node:fs";
import {
	access,
	lstat,
	mkdir,
	readdir,
	readFile,
	realpath,
	rename,
	rm,
	stat,
	utimes,
	writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { NOTHING } from "../model/seen.ts";
import type { FileChange, ReviewSource } from "../model/types.ts";
import { git, piped } from "./git.ts";

/** Not a cache: what was read can't be had again once the repository let go of it. */
const DATA = process.env.GNEISS_CACHE
	? join(process.env.GNEISS_CACHE, "seen")
	: join(homedir(), ".local", "share", "gneiss");
/** New files above this are named and not taken in: a log or a video would be copied at every look. */
const LARGE = 10 * 1024 * 1024;
const DAY = 86_400_000;
const KEPT = 90 * DAY;

export const keyOf = (...parts: string[]) => {
	const hash = createHash("sha256");
	for (const part of parts) hash.update(part).update("\0");
	return hash.digest("hex").slice(0, 16);
};

/** One name for a repository wherever it is checked out: its `origin`, else the folder its worktrees share. */
export async function repositoryOf(repo: string): Promise<string> {
	const url = (await git(repo, "config", "--get", "remote.origin.url").catch(() => "")).trim();
	const host = url.match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+\.[^/:]+)(?::\d+)?[/:](.+?)(?:\.git)?\/?$/i);
	if (host && !/^[./~]/.test(url)) return `${host[1]!.toLowerCase()}/${host[2]!.toLowerCase()}`;
	return realpath(await commonDir(repo));
}
const commonDir = async (repo: string) => resolve(repo, (await git(repo, "rev-parse", "--git-common-dir")).trim());

const objects = (store: string) => join(store, "objects");
/** For a path in a list of them: git reads one in quotes as written. */
const listed = (path: string) =>
	path.includes(delimiter) || path.startsWith('"') ? `"${path.replace(/[\\"]/g, "\\$&")}"` : path;
/** The repository with what Gneiss has of it. */
export const reading = (store: string) => ({ GIT_ALTERNATE_OBJECT_DIRECTORIES: listed(objects(store)) });
/** What git writes goes to Gneiss. */
const writing = async (repo: string, store: string) => ({
	GIT_OBJECT_DIRECTORY: objects(store),
	GIT_ALTERNATE_OBJECT_DIRECTORIES: listed(join(await commonDir(repo), "objects")),
});

export async function storeOf(repo: string, name: string): Promise<string> {
	const store = join(DATA, `${keyOf(name)}.git`);
	if (existsSync(join(store, "HEAD"))) return store;
	await mkdir(DATA, { recursive: true });
	// Whole or not there, as two looks may come at once.
	const half = `${store}.${process.pid}`;
	const empty = (await piped("git", ["hash-object", "-t", "tree", "--stdin"], { cwd: repo })).toString().trim();
	await git(DATA, "init", "-q", "--bare", ...(empty.length === 64 ? ["--object-format=sha256"] : []), half);
	await writeFile(join(half, "description"), `What was read of ${name}, kept by Gneiss.\n`);
	await rename(half, store).catch(async (error) => {
		await rm(half, { recursive: true, force: true });
		if (!existsSync(join(store, "HEAD"))) throw error;
	});
	return store;
}

/**
 * The working tree as a tree of git's, new files included, and what could not be taken in. Git's index is copied, and
 * nothing of the repository is written.
 */
export async function snapshot(
	repo: string,
	store: string,
): Promise<{ tree: string; missing: NonNullable<ReviewSource["missing"]> }> {
	const index = resolve(repo, (await git(repo, "rev-parse", "--git-path", "index")).trim());
	const copy = join(store, `index.${process.pid}`);
	const env = { ...(await writing(repo, store)), GIT_INDEX_FILE: copy };
	try {
		const at = await stat(index).catch(() => null);
		if (at) {
			await writeFile(copy, await readFile(index));
			// Git trusts a file's time only when it is older than the index: with a newer one it would miss an edit made in
			// the same moment as the last `git add`.
			const then = Math.floor(at.mtimeMs / 1000);
			await utimes(copy, then, then);
		}
		const missing: NonNullable<ReviewSource["missing"]> = [];
		const own = ["-c", "core.splitIndex=false"];
		const split = (text: string) => text.split("\0").filter(Boolean);
		await piped("git", [...own, "add", "-u", "--ignore-errors", "."], { cwd: repo, env }).catch(async (error) => {
			// Which, git says only in words.
			const changed = split(await git(repo, "ls-files", "-z"));
			for (const path of changed) {
				const info = await lstat(join(repo, path)).catch(() => null);
				if (info?.isFile() && !(await readable(join(repo, path)))) missing.push({ path, why: "unreadable" });
			}
			if (!missing.length) throw error;
		});
		const fresh: string[] = [];
		for (const path of split(await git(repo, "ls-files", "--others", "--exclude-standard", "-z"))) {
			// A repository inside this one is a folder here, and not part of the change.
			if (path.endsWith("/")) continue;
			const info = await lstat(join(repo, path)).catch(() => null);
			if (!info) continue;
			if (info.size > LARGE) missing.push({ path, why: "large" });
			else if (info.isFile() && !(await readable(join(repo, path)))) missing.push({ path, why: "unreadable" });
			else if (info.isFile() || info.isSymbolicLink()) fresh.push(path);
		}
		if (fresh.length)
			await piped("git", [...own, "update-index", "--add", "-z", "--stdin"], {
				cwd: repo,
				env,
				input: `${fresh.join("\0")}\0`,
			});
		// Of a clone that has only part of the objects, those it lacks are as git has them.
		const tree = (await piped("git", [...own, "write-tree", "--missing-ok"], { cwd: repo, env })).toString().trim();
		return { tree, missing };
	} finally {
		await rm(copy, { force: true });
		await rm(`${copy}.lock`, { force: true });
	}
}
const readable = (path: string) =>
	access(path, constants.R_OK).then(
		() => true,
		() => false,
	);

export const blobOf = (content: string) => content.split(":")[0]!;
export const modeOf = (content: string) => content.split(":")[1] ?? "100644";

/** Contents by git's id, as the bytes they are. One that is not there is left out. */
export async function contents(repo: string, store: string, ids: Iterable<string>): Promise<Map<string, Buffer>> {
	const wanted = [...new Set(ids)];
	const out = new Map<string, Buffer>();
	if (!wanted.length) return out;
	const all = await piped("git", ["cat-file", "--batch"], {
		cwd: repo,
		env: reading(store),
		input: wanted.map((id) => `${id}\n`).join(""),
	});
	let at = 0;
	for (const id of wanted) {
		const eol = all.indexOf(10, at);
		if (eol < 0) break;
		const [, type, size] = all.toString("utf8", at, eol).split(" ");
		at = eol + 1;
		if (size === undefined) continue;
		if (type === "blob") out.set(id, all.subarray(at, at + Number(size)));
		at += Number(size) + 1;
	}
	return out;
}

/** Writes contents into the store, and answers their ids in the same order. */
export async function write(repo: string, store: string, files: string[]): Promise<string[]> {
	if (!files.length) return [];
	const out = await piped("git", ["hash-object", "-w", "--no-filters", "--stdin-paths"], {
		cwd: repo,
		env: await writing(repo, store),
		input: files.map((f) => `${f}\n`).join(""),
	});
	return out.toString().trim().split("\n");
}

/**
 * A tree of just these, each a path and a content. `kept`: wholly in the store; else git leaves out what the repository
 * has already, which may go from there.
 */
export async function treeOf(
	repo: string,
	store: string,
	files: [path: string, content: string][],
	kept = false,
): Promise<string> {
	const index = join(store, `index.${process.pid}.${Math.random().toString(36).slice(2)}`);
	const to = kept ? { GIT_OBJECT_DIRECTORY: objects(store) } : await writing(repo, store);
	const env = { ...to, GIT_INDEX_FILE: index };
	try {
		await piped("git", ["-c", "core.splitIndex=false", "update-index", "-z", "--index-info"], {
			cwd: repo,
			env,
			input: files.map(([path, content]) => `${modeOf(content)} ${blobOf(content)}\t${path}\0`).join(""),
		});
		return (await piped("git", ["write-tree", "--missing-ok"], { cwd: repo, env })).toString().trim();
	} finally {
		await rm(index, { force: true });
	}
}

/**
 * Keeps a change as it is, under `key`: its files before and after, and no more, so that nothing in it can go missing.
 * What a round sent back is measured against this.
 */
export async function freeze(
	{ repo, store }: Pick<ReviewSource, "repo" | "store">,
	place: string,
	key: string,
	files: FileChange[],
): Promise<void> {
	const known = files.flatMap(({ path, old, now }) => (old && now ? [{ path, old, now }] : []));
	const real = (c: string) => c !== NOTHING && modeOf(c) !== "160000";
	await hold(
		repo,
		store,
		place,
		known.flatMap((f) => [f.old, f.now].filter(real).map(blobOf)),
	);
	for (const side of ["old", "now"] as const) {
		const tree = await treeOf(
			repo,
			store,
			known.flatMap((f): [string, string][] => (real(f[side]) ? [[f.path, f[side]]] : [])),
			true,
		);
		await git(store, "update-ref", `refs/rounds/${place}/${key}/${side}`, tree);
	}
}
/** What was frozen, by path; nothing when it is gone, or not whole. */
export async function frozen(
	store: string,
	place: string,
	key: string,
): Promise<Map<string, { old: string; now: string }> | undefined> {
	const side = async (name: string) => {
		const ref = `refs/rounds/${place}/${key}/${name}`;
		const text = await git(store, "ls-tree", "-r", "-z", ref).catch(() => undefined);
		if (text === undefined) return undefined;
		return new Map(
			text
				.split("\0")
				.filter(Boolean)
				.map((line) => {
					const [what, path] = line.split("\t") as [string, string];
					const [mode, , id] = what.split(" ") as [string, string, string];
					return [path, mode === "100644" ? id : `${id}:${mode}`];
				}),
		);
	};
	const [old, now] = await Promise.all([side("old"), side("now")]);
	if (!old || !now) return undefined;
	return new Map(
		[...new Set([...old.keys(), ...now.keys()])].map((path) => [
			path,
			{ old: old.get(path) ?? NOTHING, now: now.get(path) ?? NOTHING },
		]),
	);
}

/** Keeps contents for `place`, also once the repository has let go of them. Those gone already are left out. */
export async function hold(repo: string, store: string, place: string, ids: string[]): Promise<void> {
	const ref = `refs/seen/${place}`;
	// Before anything is kept: who sweeps at this moment leaves it alone.
	await touch(store, place);
	const env = reading(store);
	for (let tries = 0; ; tries++) {
		const before = (await git(store, "rev-parse", "--verify", "--quiet", ref).catch(() => "")).trim();
		const held = new Set(
			before ? (await git(store, "ls-tree", "--name-only", before)).split("\n").filter(Boolean) : [],
		);
		const wanted = [...new Set(ids)].filter((id) => !held.has(id));
		if (!wanted.length) return;
		const there = (
			await piped("git", ["cat-file", "--batch-check"], { cwd: repo, env, input: `${wanted.join("\n")}\n` })
		)
			.toString()
			.split("\n")
			.flatMap((line) => (line.split(" ")[1] === "blob" ? [line.split(" ")[0]!] : []));
		if (!there.length) return;
		const pack = await piped("git", ["pack-objects", "--stdout", "-q"], {
			cwd: repo,
			env,
			input: `${there.join("\n")}\n`,
		});
		await piped("git", there.length > 200 ? ["index-pack", "--stdin"] : ["unpack-objects", "-q"], {
			cwd: store,
			input: pack,
		});
		const tree = await piped("git", ["mktree", "--missing"], {
			cwd: store,
			input: [...held, ...there].map((id) => `100644 blob ${id}\t${id}\n`).join(""),
		});
		const zero = "0".repeat(there[0]!.length);
		const done = await git(store, "update-ref", ref, tree.toString().trim(), before || zero).then(
			() => true,
			(error) => {
				// Another tick at the same moment was first: what it kept stays.
				if (tries > 8) throw error;
				return false;
			},
		);
		if (done) return;
	}
}

const touch = async (store: string, place: string) => {
	await mkdir(join(store, "opened"), { recursive: true });
	await writeFile(join(store, "opened", place), "");
};

/**
 * Notes that a place is looked at. Once a week, in the stores of all repositories: what was read in places nobody
 * opened for long goes, and snapshots of more than two weeks ago.
 */
export async function tend(store: string, place: string): Promise<void> {
	await touch(store, place);
	const swept = join(DATA, "swept");
	const last = await stat(swept).catch(() => null);
	if (last && Date.now() - last.mtimeMs < 7 * DAY) return;
	await writeFile(swept, "");
	const stores = (await readdir(DATA)).filter((name) => name.endsWith(".git")).map((name) => join(DATA, name));
	// One that can't be tidied is no reason not to open a review.
	for (const each of stores) await forget(each).catch(() => {});
	// By itself, after the page has its answer, and one after the other.
	const tidy = 'for store; do git -C "$store" gc --quiet --prune=2.weeks.ago; done';
	spawn("sh", ["-c", tidy, "sh", ...stores], { detached: true, stdio: "ignore" })
		.on("error", () => {})
		.unref();
}

/** Lets go of what was read in places nobody opened for long. Their marks stay, and then say "changed", never "read". */
async function forget(store: string): Promise<void> {
	const opened = join(store, "opened");
	for (const place of await readdir(opened).catch(() => [])) {
		const ref = `refs/seen/${place}`;
		const held = (await git(store, "rev-parse", "--verify", "--quiet", ref).catch(() => "")).trim();
		const at = await stat(join(opened, place));
		if (Date.now() - at.mtimeMs < KEPT) continue;
		// Only as it was when its age was looked at: what is kept meanwhile stays.
		if (held) await git(store, "update-ref", "-d", ref, held);
		const rounds = await git(store, "for-each-ref", "--format=%(refname)", `refs/rounds/${place}/`);
		for (const round of rounds.split("\n").filter(Boolean)) await git(store, "update-ref", "-d", round);
		await rm(join(opened, place), { force: true });
	}
}
