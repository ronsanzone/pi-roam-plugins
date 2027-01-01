// What readers get to see of a change. They read git's objects of its two states, through the few functions here: never
// the folder, nothing git ignores, and nothing of the repository is run.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Effect, type Left, type Place, type Plan, type Report, scopeOf } from "../model/findings.ts";
import { toRead } from "../model/order.ts";
import { AGAIN, CHECK, FIND, REACH, STILL, TOOLS, WEIGH } from "../model/reading.ts";
import { NOTHING, type Since, type Step } from "../model/seen.ts";
import type { Facts, FileChange, Review, ReviewSource } from "../model/types.ts";
import { reviewOf } from "./desk.ts";
import { editsOf } from "./edits.ts";
import { git, piped, readFiles, run } from "./git.ts";
import type { FilePatch } from "./patch.ts";
import { newSince } from "./seen.ts";
import { misshapen } from "./shape.ts";
import { freeze, frozen, reading } from "./store.ts";

/** How many read the change side by side, each a piece of it. */
const MOST = 4;
/** A reader's piece is at most so full, as what it opens itself has to fit too. */
const FULL = 0.92;
/** A file longer than this is shown to here, and the rest by `diff`. */
const LONG = 150_000;
const PIECE = 60_000;
/** How near a new edit something has to stand to have come with it. */
const NEAR = 3;

type Patch = Pick<FilePatch, "file" | "text">;

/** Each line of a patch by its number, and which there are. */
export function numbered(text: string): { text: string; added: Set<number>; deleted: Set<number> } {
	const out: string[] = [];
	const added = new Set<number>();
	const deleted = new Set<number>();
	let old = 0;
	let now = 0;
	let left: [number, number] = [0, 0];
	for (const line of text.split("\n")) {
		if (left[0] <= 0 && left[1] <= 0) {
			const at = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)/);
			if (!at) continue;
			old = Number(at[1]);
			now = Number(at[3]);
			left = [Number(at[2] ?? 1), Number(at[4] ?? 1)];
			out.push(`@@${at[5]}`);
			continue;
		}
		const words = line.slice(1, 2000);
		if (line[0] === "-") {
			deleted.add(old);
			out.push(`-${old++}|${words}`);
			left[0]--;
		} else if (line[0] === "+") {
			added.add(now);
			out.push(`+${now++}|${words}`);
			left[1]--;
		} else if (line[0] !== "\\") {
			out.push(` ${now++}|${words}`);
			old++;
			left[0]--;
			left[1]--;
		}
	}
	return { text: out.join("\n"), added, deleted };
}

/** What git does for a reader: nothing of the repository's own is run, and nothing is fetched. */
const quiet = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotepath=off"];
const alone = (source: ReviewSource) => ({
	...reading(source.store),
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_LITERAL_PATHSPECS: "1",
	GIT_OPTIONAL_LOCKS: "0",
});
const ask = (source: ReviewSource, args: string[]) => run("git", [...quiet, ...args], source.repo, alone(source));
const sideOf = (source: ReviewSource, side: "old" | "new") => (side === "old" ? source.base : source.tree);

/** Keys by their usual name, should somebody have put them into git. */
const KEYS =
	/(^|\/)\.env(\.(?!(example|sample|template|dist)$)[^/]+)?$|(^|\/)id_(rsa|dsa|ecdsa|ed25519)$|\.(pem|p12|pfx)$/i;
const shutOf = new Map<string, Promise<Set<string>>>();
/**
 * Files in git that it ignores by now, as its own rules say in either state of the change, and those that hold keys.
 * Asked in an empty folder with no more than those rules in it: a pull request's clone has no files to ask about.
 */
function shutIn(source: ReviewSource): Promise<Set<string>> {
	const key = `${source.base} ${source.tree}`;
	const known = shutOf.get(key);
	if (known) return known;
	const made = (async () => {
		const names = async (rev: string) =>
			(await ask(source, ["ls-tree", "-r", "-z", "--name-only", rev])).split("\0").filter(Boolean);
		const [old, now] = await Promise.all([names(source.base), names(source.tree)]);
		const all = [...new Set([...now, ...old])];
		const shut = new Set(all.filter((p) => KEYS.test(p)));
		const rules = (list: string[]) => list.filter((p) => /(^|\/)\.gitignore$/.test(p)).slice(0, 2000);
		const folder = await mkdtemp(join(tmpdir(), "gneiss-shut-"));
		try {
			await git(folder, "init", "-q");
			// The old ones first: where both states have a say, the newer counts.
			const texts = new Map([
				...(await readFiles(
					source,
					source.base,
					rules(old).filter((p) => !now.includes(p)),
				)),
				...(await readFiles(source, source.tree, rules(now))),
			]);
			if (!texts.size) return shut;
			for (const [path, text] of texts) {
				await mkdir(dirname(join(folder, path)), { recursive: true });
				await writeFile(join(folder, path), text);
			}
			const found = await piped("git", ["check-ignore", "--no-index", "-z", "--stdin"], {
				cwd: folder,
				input: `${all.join("\0")}\0`,
				fine: [0, 1],
			});
			for (const path of found.toString().split("\0").filter(Boolean)) shut.add(path);
			return shut;
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	})();
	shutOf.set(key, made);
	return made;
}

const shown = new Map<string, Promise<Patch[]>>();
/** What there is to read: the change, or what is new in it since the code kept under `since`. */
function toShow(found: { review: Review; patches: FilePatch[] }, since?: string): Promise<Patch[]> {
	const key = `${found.review.id} ${since}`;
	const made = shown.get(key) ?? showing(found, since);
	shown.set(key, made);
	return made;
}
async function showing(
	{ review, patches }: { review: Review; patches: FilePatch[] },
	since?: string,
): Promise<Patch[]> {
	if (since === undefined) return patches;
	const before = await frozen(review.source.store, review.place, since);
	if (!before) throw new Error("What was read then is gone. Have all of it read again.");
	const { files } = review.facts;
	const steps: Step[] = [...before].map(([path, { old, now }]) => ({
		...{ path, from: old, to: now, place: review.place, at: 1 },
	}));
	const asks = files.flatMap((f) => {
		const mine = steps.filter((s) => s.path === f.path || s.path === f.oldPath);
		return mine.length ? [{ path: f.path, steps: mine }] : [];
	});
	const fresh = files.filter((f) => !asks.some((a) => a.path === f.path)).map((f) => f.path);
	const used = new Set(asks.flatMap((a) => a.steps.map((s) => s.path)));
	const loose = steps.filter((s) => !used.has(s.path) && s.to !== NOTHING);
	const found: Record<string, Since> = await newSince(review.source, files, {
		ask: asks,
		fresh: loose.length ? fresh : [],
		loose: fresh.length ? loose : [],
	});
	return files.flatMap((file): Patch[] => {
		const news = found[file.path];
		const whole = patches.find((p) => p.file.path === file.path)!;
		if (!news) return [whole];
		if (news.state === "read") return [];
		if (news.why === "lost") return [whole];
		return news.patch === undefined ? [] : [{ file: { ...file, add: news.add, del: news.del }, text: news.patch }];
	});
}

/** Files that use one another go to the same reader, and each gets about as much. */
function slices(files: FileChange[], size: Map<string, number>, facts: Facts, count: number): string[][] {
	const links = new Map<string, Set<string>>();
	for (const { from, to } of facts.edges) {
		const [a, b] = [from.split("#")[0]!, to.split("#")[0]!];
		if (a === b) continue;
		(links.get(a) ?? links.set(a, new Set()).get(a)!).add(b);
		(links.get(b) ?? links.set(b, new Set()).get(b)!).add(a);
	}
	const total = files.reduce((n, f) => n + size.get(f.path)!, 0);
	const groups = Array.from({ length: count }, () => ({ paths: [] as string[], size: 0 }));
	const folder = (p: string) => p.split("/").slice(0, -1).join("/");
	for (const { path } of [...files].sort((a, b) => size.get(b.path)! - size.get(a.path)!)) {
		const own = size.get(path)!;
		const near = (g: (typeof groups)[number]) =>
			g.paths.reduce((n, p) => n + (links.get(path)?.has(p) ? 2 : 0) + (folder(p) === folder(path) ? 1 : 0), 0);
		const open = groups.filter((g) => g.size + own <= (total / count) * 1.08);
		const at = (open.length ? open : groups).sort((a, b) => near(b) - near(a) || a.size - b.size)[0]!;
		at.paths.push(path);
		at.size += own;
	}
	const order = new Map(files.map((f, i) => [f.path, i]));
	return groups.filter((g) => g.paths.length).map((g) => g.paths.sort((a, b) => order.get(a)! - order.get(b)!));
}

export interface Wanted {
	/** Characters one reader has room for. */
	room: number;
	/** What is new since the code kept under this name. */
	since?: string;
	/** Files that were read already. */
	skip?: string[];
}

/** Who would read what, and what nobody would. */
export async function planOf(
	id: string,
	{ room, since, skip = [] }: Wanted,
): Promise<Plan & { place: string; scope: string }> {
	const found = await reviewOf(id);
	const { review } = found;
	const shut = await shutIn(review.source);
	const done = new Set(skip);
	const show = (await toShow(found, since)).filter(({ file }) => !done.has(file.path));
	const closed = (f: FileChange) => shut.has(f.path) || (f.oldPath !== undefined && shut.has(f.oldPath));
	const left: Left = {
		...{ full: [], lines: 0, generated: show.filter((p) => p.file.noise).length, partly: [] },
		shut: show.filter((p) => closed(p.file)).map((p) => p.file.path),
		tests: show.filter((p) => p.file.test && !p.file.noise && !closed(p.file)).map((p) => p.file.path),
	};
	const real = show.filter((p) => !p.file.noise && !p.file.test && !closed(p.file));
	const size = new Map(real.map((p) => [p.file.path, Math.min(LONG, numbered(p.text).text.length) + 100]));
	const uses = new Map<string, number>();
	for (const e of review.facts.edges) {
		const to = e.to.split("#")[0]!;
		uses.set(to, (uses.get(to) ?? 0) + 1);
	}
	// What does not fit is left for another press: lists and prose first, then the code the rest uses least.
	const worth = (f: FileChange) => {
		const lines = f.add + f.del;
		const kind = toRead([f]);
		return (
			(kind * 2 > lines ? 1e6 : kind * 1e5 > lines ? 1e3 : 0) + (uses.get(f.path) ?? 0) * 8 + Math.min(400, lines)
		);
	};
	const most = room * FULL * MOST;
	let full = 0;
	const taken = new Set<string>();
	for (const { file } of [...real].sort((a, b) => worth(b.file) - worth(a.file))) {
		const own = size.get(file.path)!;
		if (full + own > most) continue;
		full += own;
		taken.add(file.path);
	}
	const files = real.filter((p) => taken.has(p.file.path)).map((p) => p.file);
	const over = real.filter((p) => !taken.has(p.file.path)).map((p) => p.file);
	left.full = over.map((f) => f.path);
	left.lines = over.reduce((n, f) => n + f.add + f.del, 0);
	left.partly = real
		.filter((p) => taken.has(p.file.path) && numbered(p.text).text.length > LONG)
		.map((p) => p.file.path);
	const parts = files.length ? slices(files, size, review.facts, Math.ceil(full / (room * FULL))) : [];
	return {
		...{ place: review.place, scope: scopeOf(review.source.scope) },
		slices: parts,
		room: parts.map((s) => s.reduce((n, p) => n + size.get(p)!, 0)),
		lines: files.reduce((n, f) => n + f.add + f.del, 0),
		left,
	};
}

/** Keeps the code a pass is about, so that the next can tell what is new, and has a clone without files fetch them. */
export async function holdPass(id: string, pass: string): Promise<{ place: string; code: string }> {
	const { review } = await reviewOf(id);
	const { source, place, facts } = review;
	if (!/^[0-9a-f-]{8,40}$/.test(pass)) throw new Error("No such reading.");
	await freeze(source, place, pass, facts.files);
	await whole(source);
	return { place, code: `${source.base} ${source.tree}` };
}

/** Git would ask for the files of a clone that has none one by one, each time a reader looks for something. */
async function whole(source: ReviewSource): Promise<void> {
	const partial = (await git(source.repo, "config", "--get", "remote.origin.promisor").catch(() => "")).trim();
	if (partial !== "true") return;
	const list = (await ask(source, ["ls-tree", "-r", "-z", source.tree])).split("\0").filter(Boolean);
	const ids = list.flatMap((line) => {
		const [what, path] = line.split("\t") as [string, string];
		const [, type, id] = what.split(" ") as [string, string, string];
		return type === "blob" && !/\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|mp4|mov|woff2?|ttf|wasm|jar)$/i.test(path)
			? [id]
			: [];
	});
	const there = await piped("git", ["cat-file", "--batch-check"], {
		...{ cwd: source.repo, env: alone(source), input: `${[...new Set(ids)].join("\n")}\n` },
	});
	const missing = there
		.toString()
		.split("\n")
		.flatMap((line) => (line.endsWith(" missing") ? [line.split(" ")[0]!] : []));
	if (!missing.length) return;
	const how = ["--no-tags", "--no-write-fetch-head", "--recurse-submodules=no", "--filter=blob:none", "--stdin"];
	await piped("git", ["-c", "fetch.negotiationAlgorithm=noop", "fetch", "-q", "origin", ...how], {
		...{ cwd: source.repo, input: `${missing.join("\n")}\n` },
	});
}

const what = (f: FileChange) =>
	`${f.oldPath ? `renamed from ${f.oldPath}` : f.change === "added" ? "new" : f.change === "removed" ? "gone" : "changed"}, +${f.add} -${f.del}`;

/** The change as a reader sees it. The same for all who read the same files of it. */
function changeText(show: Patch[], paths: string[], shut: Set<string>, since: boolean): string {
	const mine = new Set(paths);
	const shown = show.filter((p) => mine.has(p.file.path));
	const others = show.filter((p) => !mine.has(p.file.path));
	const body = shown.map(({ file, text }) => {
		const all = numbered(text).text;
		const cut = all.length > LONG ? `${all.slice(0, LONG)}\n[It goes on: \`diff\` shows all of it in pieces.]` : all;
		return `=== ${file.path} (${what(file)})\n${cut}`;
	});
	const rest = others.slice(0, 400).map(({ file }) => {
		const kind = shut.has(file.path)
			? ", not to be read"
			: file.noise
				? `, ${file.noise}`
				: file.test
					? ", test"
					: "";
		return `${file.path} (${what(file)}${kind})`;
	});
	return [
		since ? "# What is new since the change was last read" : "# The change",
		...(since ? ['"-" lines are as they were when it was last read.'] : []),
		body.join("\n\n") || "No line of code.",
		...(rest.length ? [`# Also in it, not shown\n${rest.join("\n")}`] : []),
		...(others.length > rest.length ? [`and ${others.length - rest.length} more files`] : []),
	].join("\n\n");
}

/** As it is put to another: what it says, and where. */
export type Claim = { id: string } & Record<string, unknown>;
export interface Task {
	role: "find" | "check" | "again" | "reach" | "weigh";
	/** The files shown in full. */
	paths: string[];
	/** Of several who share the change. */
	shared?: boolean;
	since?: string;
	/** To check, or open from before. */
	claims?: Claim[];
	/** Others that are known: not to be found again, or the same as one of these. */
	known?: Claim[];
}

/** What a reader is sent: the change, and what to do with it. */
export async function briefOf(id: string, task: Task): Promise<{ change: string; task: string }> {
	const found = await reviewOf(id);
	const shut = await shutIn(found.review.source);
	const show = await toShow(found, task.since);
	const list = (claims: Claim[]) => claims.map((c) => JSON.stringify(c)).join("\n");
	const known = task.known?.length ? list(task.known) : undefined;
	const share = task.shared
		? "Several readers share this change. Yours are the files shown in full: report only what starts in them, though you may read all the rest."
		: undefined;
	const reach = task.role === "reach" || task.role === "weigh";
	const parts =
		task.role === "check" || task.role === "weigh"
			? [
					reach ? WEIGH : CHECK,
					`# The claims\n${list(task.claims ?? [])}`,
					known && `# Claims from elsewhere, not for you to check, only for \`same_as\`\n${known}`,
				]
			: [
					task.claims?.length &&
						`# ${reach ? STILL : AGAIN}\n\n${list(task.claims)}\n\nThen ${reach ? "follow what the new lines do." : "read the new lines for faults of their own."}`,
					reach ? REACH : FIND,
					share,
					known && `# Known already: do not report these again, in other words either\n${known}`,
				];
	return {
		change: changeText(show, task.paths, shut, task.since !== undefined),
		task: parts.filter(Boolean).join("\n\n"),
	};
}

export interface Call {
	name: string;
	args: Record<string, unknown>;
}
export interface Told {
	/** What the reader hears. */
	text: string;
	failed?: true;
	finding?: Report;
	effect?: Omit<Effect, "id" | "pass" | "by" | "at">;
	stays?: { title: string; places: Place[] };
}

/** Does what a reader asks for, each call by itself. */
export async function toolsOf(id: string, calls: Call[], since?: string): Promise<Told[]> {
	const found = await reviewOf(id);
	const { review } = found;
	const { source } = review;
	const shut = await shutIn(source);
	return Promise.all(
		calls.map(async ({ name, args }): Promise<Told> => {
			try {
				const shape = TOOLS.find((t) => t.name === name);
				if (!shape) return { text: `There is no tool ${name}.`, failed: true };
				const wrong = misshapen(args, shape.parameters);
				if (wrong.length) return { text: `Not done. ${wrong.join("; ").replaceAll("script:", "")}`, failed: true };
				switch (name) {
					case "read":
						return { text: await readLines(source, shut, args as never) };
					case "search":
						return { text: await search(source, shut, args as never) };
					case "list":
						return { text: await list(source, shut, args as never) };
					case "diff":
						return { text: diff(await toShow(found, since), shut, args as never) };
					case "finding":
						return await finding(found, shut, args as never, since);
					case "effect":
						return await effect(found, shut, args as never, since);
					case "stays":
						return await stays(found, shut, args as never, since);
				}
				return { text: "Done." };
			} catch (error) {
				// What was found must not get lost for a fault of ours, as if nothing had been found.
				if (name === "finding" || name === "effect" || name === "stays") throw error;
				return { text: `Not done: ${(error as Error).message.slice(0, 300)}`, failed: true };
			}
		}),
	);
}

/** As git names it, or nothing: no way out of the repository, and none into git's own words for a commit. */
function inside(path: string): string | undefined {
	const clean = path.replace(/^\.\//, "").replace(/\/+$/, "");
	if (!clean || clean.startsWith("/") || /(^|\/)\.\.?(\/|$)|[\0\n]/.test(clean)) return undefined;
	return clean;
}
const OUT = "Only files of this repository can be read, by their path in it.";
const SHUT = "That file is not to be read: git ignores it, or it holds keys.";

async function linesOf(
	source: ReviewSource,
	shut: Set<string>,
	given: string,
	side: "old" | "new",
): Promise<{ path: string; lines: string[]; content: string } | string> {
	const path = inside(given);
	if (!path) return OUT;
	if (shut.has(path)) return SHUT;
	const rev = sideOf(source, side);
	const [found] = (await ask(source, ["ls-tree", "-z", rev, "--", path])).split("\0");
	const [mode, type, id] = (found?.split("\t")[0] ?? "").split(" ");
	if (type === "tree") return `${path} is a folder: \`list\` names what is in it.`;
	if (type === "commit") return `${path} is another repository, which is not here.`;
	if (type !== "blob") {
		const name = path.split("/").at(-1)!;
		const all = (await ask(source, ["ls-tree", "-r", "-z", "--name-only", rev])).split("\0");
		const near = all.filter((p) => p.endsWith(`/${name}`) && !shut.has(p)).slice(0, 5);
		return `There is no ${path} ${side === "old" ? "before the change" : "now"}.${near.length ? ` Perhaps: ${near.join(", ")}` : ""}`;
	}
	const bytes = await piped("git", [...quiet, "cat-file", "blob", id!], { cwd: source.repo, env: alone(source) });
	// What a link leads to is not followed: it may lead out of here.
	if (mode === "120000") return `${path} is a link to ${bytes.toString().slice(0, 300)}, and is not followed.`;
	if (bytes.subarray(0, 8000).includes(0)) return `${path} is not text.`;
	const text = bytes.toString();
	const lines = text.replace(/\n$/, "").split("\n");
	return { path, lines, content: mode === "100644" ? id! : `${id}:${mode}` };
}

async function readLines(
	source: ReviewSource,
	shut: Set<string>,
	{ path, from = 1, to, side = "new" }: { path: string; from?: number; to?: number; side?: "old" | "new" },
): Promise<string> {
	const found = await linesOf(source, shut, path, side);
	if (typeof found === "string") return found;
	const { lines } = found;
	const start = Math.max(1, from);
	const end = Math.min(to ?? start + 399, start + 799, lines.length);
	const text = lines.slice(start - 1, end).map((l, i) => `${start + i}|${l.slice(0, 400)}`);
	return `${text.join("\n") || "Nothing there."}${end < lines.length || start > 1 ? `\n[${lines.length} lines in all]` : ""}`;
}

async function search(
	source: ReviewSource,
	shut: Set<string>,
	{ pattern, under, side = "new" }: { pattern: string; under?: string; side?: "old" | "new" },
): Promise<string> {
	if (pattern.length > 300 || /[\0\n]/.test(pattern)) return "That pattern can't be searched for.";
	const path = under && under !== "." && under !== "/" ? inside(under) : undefined;
	if (under && under !== "." && under !== "/" && !path) return OUT;
	const rev = sideOf(source, side);
	const args = ["grep", "-n", "-I", "-z", "-E", "--no-textconv", "--no-color", "--full-name", "--max-count=60"];
	const found = await piped("git", [...quiet, ...args, "-e", pattern, rev, "--", ...(path ? [path] : [])], {
		...{ cwd: source.repo, env: alone(source), fine: [0, 1] },
	});
	const hits = found
		.toString()
		.split("\n")
		.flatMap((line) => {
			const [where, number, words] = line.split("\0");
			const file = where?.slice(rev.length + 1);
			return file && words !== undefined && !shut.has(file) && !/(^|\/)(dist|vendor|node_modules)\//.test(file)
				? [`${file}:${number}|${words.slice(0, 260)}`]
				: [];
		});
	if (!hits.length) return "Nothing.";
	return hits.length > 120
		? `${hits.slice(0, 120).join("\n")}\n[${hits.length - 120} more: narrow it with \`under\`]`
		: hits.join("\n");
}

async function list(
	source: ReviewSource,
	shut: Set<string>,
	{ under, side = "new" }: { under?: string; side?: "old" | "new" },
): Promise<string> {
	const path = under && under !== "." && under !== "/" ? inside(under) : undefined;
	if (under && under !== "." && under !== "/" && !path) return OUT;
	const all = await ask(source, [
		...["ls-tree", "-r", "-z", "--name-only", sideOf(source, side)],
		...(path ? ["--", `${path}/`] : []),
	]);
	const names = all.split("\0").filter((p) => p && !shut.has(p));
	if (!names.length) return "Nothing there.";
	if (names.length <= 400) return names.join("\n");
	// Too many to name: the folders, and how many are in each.
	const deep = path ? path.split("/").length + 1 : 1;
	const count = new Map<string, number>();
	for (const name of names) {
		const bits = name.split("/");
		const at = bits.length > deep ? `${bits.slice(0, deep).join("/")}/` : name;
		count.set(at, (count.get(at) ?? 0) + 1);
	}
	return [...count]
		.slice(0, 400)
		.map(([at, n]) => (at.endsWith("/") ? `${at} (${n} files)` : at))
		.join("\n");
}

function diff(show: Patch[], shut: Set<string>, { path, piece = 1 }: { path: string; piece?: number }): string {
	if (shut.has(path)) return SHUT;
	const found = show.find((p) => p.file.path === path);
	if (!found) return "That file is not in the change.";
	const { text } = numbered(found.text);
	const pieces = Math.max(1, Math.ceil(text.length / PIECE));
	const at = Math.min(pieces, Math.max(1, piece));
	return `${text.slice((at - 1) * PIECE, at * PIECE) || "No line changed."}${pieces > 1 ? `\n[piece ${at} of ${pieces}]` : ""}`;
}

interface Named {
	file: string;
	line: number;
	side: "old" | "new";
	quote: string;
}
type Opened = { review: Review; patches: FilePatch[] };
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const refused = (wrong: string[]): Told => ({
	text: `Not kept. ${wrong.join("; ")}. Put it right and report it again.`,
	failed: true,
});

/** The places a report names, each where its words stand; what is wrong with the others goes into `wrong`. */
async function placesOf(
	{ review, patches }: Opened,
	shut: Set<string>,
	given: Named[],
	since: string | undefined,
	wrong: string[],
): Promise<Place[]> {
	const plain = (s: string) => s.replace(/\s+/g, " ").trim();
	const places: Place[] = [];
	const show = since === undefined ? patches : await toShow({ review, patches }, since);
	const edited = (path: string, side: "old" | "new", line: number): boolean => {
		const patch = show.find((p) => p.file.path === path || (side === "old" && p.file.oldPath === path));
		if (!patch) return false;
		// What was read last has lines of its own that no side here has: near a new edit is as good as on it.
		if (since !== undefined)
			return (
				side === "new" && editsOf(path, patch.text).some((e) => line >= e.line - NEAR && line <= e.endLine + NEAR)
			);
		const { added, deleted } = numbered(patch.text);
		return (side === "old" ? deleted : added).has(line);
	};
	for (const p of given) {
		const read = await linesOf(review.source, shut, p.file, p.side);
		if (typeof read === "string") {
			wrong.push(`${p.file}: ${read}`);
			continue;
		}
		const { lines, path, content } = read;
		const quote = plain(p.quote.split("\n")[0]!.replace(/^[-+ ]?\d+\|/, ""));
		const has = (line: number) => quote.length > 1 && plain(lines[line - 1] ?? "").includes(quote);
		let line = p.line;
		for (let off = 0; off < lines.length && !has(line); off++)
			line = has(p.line - off) ? p.line - off : has(p.line + off) ? p.line + off : p.line;
		if (!has(line)) {
			wrong.push(`${path}:${p.line} (${p.side}): that text is not in the file`);
			continue;
		}
		const from = Math.max(1, line - 3);
		places.push({
			...{ path, side: p.side, line, quote: lines[line - 1]!, content },
			around: { from, lines: lines.slice(from - 1, line + 3).map((l) => l.slice(0, 300)) },
			...(edited(path, p.side, line) ? { changed: true as const } : {}),
		});
	}
	return places;
}
/** A note about it belongs on a changed line: only those are in the code one reads. */
function leading(places: Place[]): Place[] {
	const at = places.findIndex((p) => p.changed);
	return at < 0 ? places : [places[at]!, ...places.slice(0, at), ...places.slice(at + 1)];
}

/** Keeps a report when each of its places says what it is said to, and the change is what brings it in. */
async function finding(
	found: Opened,
	shut: Set<string>,
	given: Omit<Report, "places"> & { places: Named[] },
	since?: string,
): Promise<Told> {
	const wrong: string[] = [];
	const places = await placesOf(found, shut, given.places.slice(0, 8), since, wrong);
	if (!given.places.length) wrong.push("name at least one place");
	else if (!wrong.length && !places.some((p) => p.changed))
		wrong.push("no place is a changed line: name the changed line that brings it in, or leave it out");
	if (wrong.length) return refused(wrong);
	const { title, how, fix, weight } = given;
	const report = { title: cut(title, 300), how: cut(how, 2000), fix: cut(fix, 1000), weight };
	return { text: "Kept.", finding: { ...report, places: leading(places).slice(0, 5) } };
}

/** The same of an effect: a changed line brings it about, and every step of the way is there. */
async function effect(
	found: Opened,
	shut: Set<string>,
	given: Pick<Effect, "title" | "who" | "when" | "before" | "after" | "sure" | "rests"> & {
		cause: Named[];
		path: Named[];
	},
	since?: string,
): Promise<Told> {
	const wrong: string[] = [];
	const cause = await placesOf(found, shut, given.cause.slice(0, 4), since, wrong);
	const path = await placesOf(found, shut, given.path.slice(0, 6), since, wrong);
	if (!wrong.length && !cause.some((p) => p.changed))
		wrong.push("no cause is a changed line: name the changed line that brings it about, or leave it out");
	if (given.sure !== "proven" && !given.rests.trim())
		wrong.push("say in `rests` what it rests on, or what would settle it");
	if (wrong.length) return refused(wrong);
	const { who, sure } = given;
	return {
		text: "Kept.",
		effect: {
			...{
				kind: "effect",
				title: cut(given.title, 300),
				who,
				sure,
				rests: sure === "proven" ? "" : cut(given.rests, 600),
			},
			...{ when: cut(given.when, 500), before: cut(given.before, 600), after: cut(given.after, 600) },
			...{ places: [...leading(cause), ...path], causes: cause.length },
		},
	};
}

async function stays(
	found: Opened,
	shut: Set<string>,
	{ text, place }: { text: string; place: Named },
	since?: string,
): Promise<Told> {
	const wrong: string[] = [];
	const places = await placesOf(found, shut, [place], since, wrong);
	return wrong.length ? refused(wrong) : { text: "Kept.", stays: { title: cut(text, 400), places } };
}
