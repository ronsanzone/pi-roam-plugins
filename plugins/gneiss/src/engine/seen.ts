import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { covers, type Judged, NOTHING, reach, type Since, type Step } from "../model/seen.ts";
import type { FileChange, ReviewSource } from "../model/types.ts";
import { patchBetween, readRaw } from "./git.ts";
import { splitPatch } from "./patch.ts";
import { blobOf, contents, modeOf, treeOf, write } from "./store.ts";

export type Asked = Pick<Judged, "ask" | "fresh" | "loose">;
/** What was read, and where the base branch was then. */
interface Was {
	base: string;
	head: string;
}

/**
 * What is new in files that were read once. A file counts as read only when what is there now is, byte for byte, what
 * was read, or what git makes of that and the base branch's own edits without a conflict.
 */
export async function newSince(
	source: ReviewSource,
	files: FileChange[],
	asked: Asked,
): Promise<Record<string, Since>> {
	try {
		return await newIn(source, files, asked);
	} catch (error) {
		// Trouble with one must not keep the rest from being read: on its own again, and shown whole where that fails too.
		console.error("gneiss: what was read could not be compared", error);
		const { ask, fresh, loose } = asked;
		const out: Record<string, Since> = {};
		const alone = [
			...ask.map((a) => ({ ask: [a], fresh: [], loose: [] })),
			...(fresh.length ? [{ ask: [], fresh, loose }] : []),
		];
		for (const one of alone)
			try {
				Object.assign(out, await newIn(source, files, one));
			} catch {
				for (const { path } of one.ask) out[path] = { state: "changed", add: 0, del: 0, why: "lost" };
			}
		return out;
	}
}

async function newIn(
	source: ReviewSource,
	files: FileChange[],
	{ ask, fresh, loose }: Asked,
): Promise<Record<string, Since>> {
	const { repo, store } = source;
	const byPath = new Map(files.map((f) => [f.path, f]));
	const out: Record<string, Since> = {};
	const names = await renamed(source, byPath, fresh, loose);
	const asks = [...ask, ...names];

	// Where each starts: the last content its steps lead to from today's base, else what was read over another base.
	const starts = new Map<string, { from: string } | { was: Was[] }>();
	for (const { path, steps } of asks) {
		const file = byPath.get(path);
		if (file?.old === undefined || file.now === undefined) continue;
		if (covers(file, steps)) {
			out[path] = { state: "read", add: 0, del: 0 };
			continue;
		}
		const last = newest(reach(file.old, steps), file.old, steps);
		starts.set(path, last === undefined ? { was: ends(steps) } : { from: last });
	}

	const ids = new Set<string>();
	const need = (...all: string[]) => {
		for (const c of all) if (c !== NOTHING && modeOf(c) !== "160000") ids.add(blobOf(c));
	};
	for (const [path, start] of starts) {
		const file = byPath.get(path)!;
		need(file.old!, file.now!);
		if ("from" in start) need(start.from);
		else for (const { base, head } of start.was) need(base, head);
	}
	const held = await contents(repo, store, ids);
	const there = (c: string) => c === NOTHING || held.has(blobOf(c));

	// What is shown: from one content to another. Those with what the base branch did are made here first.
	const shown = new Map<string, { from: string; why?: "clash"; moved?: true }>();
	const lost = (path: string) => void (out[path] = { state: "changed", add: 0, del: 0, why: "lost" });
	const folder = await mkdtemp(join(tmpdir(), "gneiss-since-"));
	try {
		const made: { path: string; file: string; mode: string; clash: boolean }[] = [];
		const carry = [...starts].entries();
		const work = async () => {
			for (const [i, [path, start]] of carry) {
				const file = byPath.get(path)!;
				const [old, now] = [file.old!, file.now!];
				if ("from" in start) {
					if (there(start.from) && there(now)) shown.set(path, { from: start.from });
					else lost(path);
					continue;
				}
				const was = start.was.filter((w) => there(w.base) && there(w.head));
				if (!was.length || !there(old) || !there(now)) {
					lost(path);
					continue;
				}
				let best: { text: Buffer; clash: boolean; mode: string } | undefined;
				for (const { base, head } of was) {
					// A file that came, went or became another kind of thing on either way is not one git can carry over.
					const same =
						[base, head, old, now].every((c) => c !== NOTHING) &&
						modeOf(base) === modeOf(old) &&
						modeOf(head) === modeOf(now);
					if (!same) continue;
					const merged = await merge(join(folder, String(i)), held, { base, head }, old);
					if (!merged) continue;
					if (!merged.clash && merged.text.equals(held.get(blobOf(now))!)) {
						out[path] = { state: "read", add: 0, del: 0, moved: true };
						best = undefined;
						break;
					}
					best ??= { ...merged, mode: modeOf(head) };
				}
				if (out[path]) continue;
				if (best) {
					const name = join(folder, `${i}.made`);
					await writeFile(name, best.text);
					made.push({ path, file: name, mode: best.mode, clash: best.clash });
				} else if (was[0]!.head !== now) shown.set(path, { from: was[0]!.head, why: "clash" });
				// The same content over a base that is another: what it does to the base is not what was read.
				else out[path] = { state: "changed", add: 0, del: 0, why: "clash" };
			}
		};
		await Promise.all(Array.from({ length: 8 }, work));
		const written = await write(
			repo,
			store,
			made.map((m) => m.file),
		);
		made.forEach(({ path, mode, clash }, i) => {
			const from = mode === "100644" ? written[i]! : `${written[i]}:${mode}`;
			shown.set(path, { from, moved: true, ...(clash ? { why: "clash" } : {}) });
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
	const name = () => {
		for (const { path, as } of names) if (out[path]) out[path].as = as;
		return out;
	};
	if (!shown.size) return name();

	const some = (content: (path: string) => string) =>
		treeOf(
			repo,
			store,
			[...shown.keys()].flatMap((path) =>
				content(path) === NOTHING ? [] : [[path, content(path)] as [string, string]],
			),
		);
	const [from, to] = await Promise.all([some((p) => shown.get(p)!.from), some((p) => byPath.get(p)!.now!)]);
	// Without looking for renames among them: each is compared with itself.
	const patch = await patchBetween(source, from, to, "--no-renames");
	const raw = await readRaw(source, from, to, "--no-renames");
	const patches = splitPatch(patch);
	const paired = patches.length === raw.length;
	const edits = new Map(patches.map((p, i) => [paired ? raw[i]!.path : p.file.path, p]));
	for (const [path, { from: start, ...how }] of shown) {
		const p = edits.get(path);
		out[path] = {
			state: "changed",
			add: p?.file.add ?? 0,
			del: p?.file.del ?? 0,
			from: start,
			...how,
			...(p ? { patch: p.text } : {}),
		};
	}
	return name();
}

/** The content where those reached end, the newest of several, the start left out. */
function newest(reached: Map<string, number>, start: string, steps: Step[]): string | undefined {
	const on = [...reached].filter(([c]) => c !== start);
	// Read in whatever order, a chain ends where nothing leads on; one that leads back, where one was last.
	const last = on.filter(([c]) => !steps.some((s) => s.from === c && s.to !== c));
	return (last.length ? last : on).sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Each run of steps as one, the newest three: a file read commit by commit was read whole. */
function ends(steps: Step[]): Was[] {
	const arrived = new Set(steps.map((s) => s.to));
	const first = steps.filter((s) => !arrived.has(s.from));
	return [...new Set((first.length ? first : steps).map((s) => s.from))]
		.map((base) => {
			const reached = reach(base, steps);
			// A file that was only renamed was read from a content to itself.
			const head = newest(reached, base, steps) ?? base;
			return { base, head, at: reached.get(head) ?? steps.findLast((s) => s.from === base)!.at };
		})
		.sort((a, b) => b.at - a.at)
		.slice(0, 3);
}

/** What was read, as it would be over the base of today. Nothing where git can't say, such as of a picture. */
function merge(
	name: string,
	held: Map<string, Buffer>,
	{ base, head }: Was,
	now: string,
): Promise<{ text: Buffer; clash: boolean } | undefined> {
	const run = (...how: string[]) =>
		new Promise<{ code: number; text: Buffer }>((resolve) => {
			execFile(
				"git",
				["merge-file", "-p", "-q", ...how, `${name}.read`, `${name}.old`, `${name}.now`],
				{ encoding: "buffer", maxBuffer: 1 << 28, timeout: 60_000 },
				(error, text) => resolve({ code: error ? (typeof error.code === "number" ? error.code : 255) : 0, text }),
			);
		});
	return (async () => {
		await Promise.all([
			writeFile(`${name}.read`, held.get(blobOf(head))!),
			writeFile(`${name}.old`, held.get(blobOf(base))!),
			writeFile(`${name}.now`, held.get(blobOf(now))!),
		]);
		const clean = await run();
		if (clean.code === 0) return { text: clean.text, clash: false };
		// Above 127 it failed; below, that is how many conflicts there are. Ours is what was read.
		if (clean.code > 127) return undefined;
		const ours = await run("--ours");
		return ours.code === 0 ? { text: ours.text, clash: true } : undefined;
	})();
}

/** Files that were read under a name that is gone: git finds which new one each became. */
async function renamed(
	source: ReviewSource,
	files: Map<string, FileChange>,
	fresh: string[],
	loose: Step[],
): Promise<(Judged["ask"][number] & { as: string })[]> {
	if (!fresh.length || !loose.length) return [];
	const { repo, store } = source;
	const last = new Map<string, Step>();
	for (const s of loose) if ((last.get(s.path)?.at ?? -1) <= s.at) last.set(s.path, s);
	const held = await contents(
		repo,
		store,
		[...last.values()].map((s) => blobOf(s.to)),
	);
	const gone = [...last.values()].filter((s) => held.has(blobOf(s.to)));
	const now = fresh.filter((p) => modeOf(files.get(p)!.now ?? NOTHING) !== "160000" && files.get(p)!.now);
	if (!gone.length || !now.length) return [];
	const [was, is] = await Promise.all([
		treeOf(
			repo,
			store,
			gone.map((s) => [s.path, s.to]),
		),
		treeOf(
			repo,
			store,
			now.map((p) => [p, files.get(p)!.now!]),
		),
	]);
	return (await readRaw(source, was, is)).flatMap(({ path, oldPath }) =>
		oldPath ? [{ path, as: oldPath, steps: loose.filter((s) => s.path === oldPath) }] : [],
	);
}
