import { type Block, blocksOf, isDocument, locate, onlyPlace } from "../model/blocks.ts";
import type { Anchor } from "../model/marks.ts";
import { NOTHING } from "../model/seen.ts";
import type { FileChange, ReviewSource } from "../model/types.ts";
import { run } from "./git.ts";
import { blobOf, contents, modeOf, reading } from "./store.ts";

export type Lines = Extract<Anchor, { kind: "lines" }>;
/** Where a note's lines are in the code of today. `gone` is where they were. */
export interface Followed {
	state: "same" | "edited" | "moved" | "gone";
	path: string;
	side: "old" | "new";
	line: number;
	endLine: number;
	/** The content they are of. */
	content?: string;
	/** The words chosen in a document are not there any more. */
	rewritten?: true;
}
interface Hunk {
	old: number;
	olds: number;
	now: number;
	news: number;
}

/** Follows lines from the content they were chosen in to the one there is now. Always from the first, so an edit taken back brings them back. */
export async function follow(
	source: ReviewSource,
	files: FileChange[],
	notes: { id: string; anchor: Lines }[],
): Promise<Record<string, Followed>> {
	const { repo, store } = source;
	const byPath = new Map(files.map((f) => [f.path, f]));
	const byOld = new Map(files.flatMap((f) => (f.oldPath ? [[f.oldPath, f] as const] : [])));
	const fileOf = (path: string) => byPath.get(path) ?? byOld.get(path);
	const real = (c: string | undefined): c is string => c !== undefined && c !== NOTHING && modeOf(c) !== "160000";
	const out: Record<string, Followed> = {};

	const wanted = new Set<string>();
	for (const { anchor } of notes) {
		const file = fileOf(anchor.path);
		for (const c of [anchor.content, file?.[anchor.side === "old" ? "old" : "now"]])
			if (real(c)) wanted.add(blobOf(c));
	}
	const held = await contents(repo, store, wanted);
	const linesOf = (c: string | undefined) => (real(c) ? held.get(blobOf(c))?.toString().split("\n") : undefined);
	const between = new Map<string, Promise<Hunk[]>>();
	const hunks = (from: string, to: string) => {
		const key = `${from} ${to}`;
		const known = between.get(key);
		if (known) return known;
		const made = hunksOf(source, blobOf(from), blobOf(to));
		between.set(key, made);
		return made;
	};
	let others: [FileChange, string[]][] | undefined;
	/** Once and nowhere else in the change, and long enough to be told from any other lines. */
	const elsewhere = async (quote: string[], but: string) => {
		if (quote.join("").replace(/[\s{}()[\];,]/g, "").length < 12) return undefined;
		if (!others) {
			const all = files.filter((f) => real(f.now) && !f.noise);
			const texts = await contents(
				repo,
				store,
				all.map((f) => blobOf(f.now!)),
			);
			others = all.flatMap((f) => {
				const text = texts.get(blobOf(f.now!));
				return text ? [[f, text.toString().split("\n")] as [FileChange, string[]]] : [];
			});
		}
		const hits = others.flatMap(([f, text]) => places(text, quote).map((line) => ({ f, line })));
		const only = hits.length === 1 ? hits[0] : undefined;
		return only && { path: only.f.path, line: only.line, content: only.f.now!, same: only.f.path === but };
	};

	await Promise.all(
		notes.map(async ({ id, anchor }) => {
			const { path, side, line, endLine, content } = anchor;
			const quote = anchor.quote.replace(/\n$/, "").split("\n");
			const long = endLine - line;
			const file = fileOf(path);
			const now = file?.[side === "old" ? "old" : "now"];
			const there = linesOf(now);
			const lost = (at = line): Followed => ({
				state: "gone",
				path: file?.path ?? path,
				side,
				line: at,
				endLine: at,
			});
			const moved = async (at?: number) => {
				const hit = side === "new" ? await elsewhere(quote, file?.path ?? path) : undefined;
				if (!hit) return lost(at);
				return {
					state: "moved" as const,
					path: hit.path,
					side,
					line: hit.line,
					endLine: hit.line + long,
					content: hit.content,
				};
			};
			if (!file || !there || !now) {
				out[id] = await moved();
				return;
			}
			const before = linesOf(content);
			if (!content || !before) {
				// From before notes kept what they were on, or that is gone: by what they say, at the nearest place.
				const found = places(there, quote).sort((a, b) => Math.abs(a - line) - Math.abs(b - line))[0];
				out[id] = found
					? { state: "same", path: file.path, side, line: found, endLine: found + long, content: now }
					: await moved();
				return;
			}
			if (blobOf(content) === blobOf(now)) {
				out[id] = { state: "same", path: file.path, side, line, endLine, content: now };
				return;
			}
			const all = await hunks(content, now);
			const shift = (l: number) =>
				all.reduce((n, h) => ((h.olds ? h.old + h.olds - 1 : h.old) < l ? n + h.news - h.olds : n), l);
			const hit = all.filter((h) =>
				h.olds ? h.old <= endLine && h.old + h.olds - 1 >= line : h.old >= line && h.old < endLine,
			);
			if (!hit.length) {
				out[id] = {
					state: "same",
					path: file.path,
					side,
					line: shift(line),
					endLine: shift(endLine),
					content: now,
				};
				return;
			}
			const gone = new Set(hit.flatMap((h) => Array.from({ length: h.olds }, (_, i) => h.old + i)));
			const left = Array.from({ length: long + 1 }, (_, i) => line + i).filter((l) => !gone.has(l));
			if (!left.length) {
				const other = await moved(Math.max(1, hit[0]!.now));
				if (other.state === "moved") {
					out[id] = other;
					return;
				}
			}
			const spots = [...left.map(shift), ...hit.flatMap((h) => (h.news ? [h.now, h.now + h.news - 1] : []))];
			out[id] = spots.length
				? {
						state: "edited",
						path: file.path,
						side,
						line: Math.min(...spots),
						endLine: Math.max(...spots),
						content: now,
					}
				: lost(Math.max(1, hit[0]!.now));
		}),
	);
	const read = new Map<string, Block[] | undefined>();
	const blocksIn = async (c: string) => {
		if (!read.has(c)) {
			const text = held.get(blobOf(c)) ?? (await contents(repo, store, [blobOf(c)])).get(blobOf(c));
			read.set(c, text && blocksOf(text.toString()));
		}
		return read.get(c);
	};
	for (const { id, anchor } of notes) {
		const { words, nth, side } = anchor;
		const at = out[id]!;
		if (words === undefined || !isDocument(at.path)) continue;
		const file = fileOf(at.path);
		const content = at.content ?? file?.[side === "old" ? "old" : "now"];
		const blocks = real(content) ? await blocksIn(content) : undefined;
		const found = blocks && at.state !== "gone" ? locate(blocks, { ...at, words, nth }) : undefined;
		if (found) {
			const all = [...found.keys()];
			// Another sentence of the paragraph changed, and not the one it is about.
			out[id] = {
				...at,
				state: at.state === "edited" ? "same" : at.state,
				line: all[0]!.line,
				endLine: all.at(-1)!.endLine,
			};
			continue;
		}
		const only = blocks && side === "new" ? onlyPlace(blocks, words) : undefined;
		out[id] = only ? { ...at, ...only, state: "moved", content } : { ...at, rewritten: true };
	}
	return out;
}

function places(text: string[], quote: string[]): number[] {
	const out: number[] = [];
	for (let i = 0; i + quote.length <= text.length; i++) if (quote.every((q, n) => text[i + n] === q)) out.push(i + 1);
	return out;
}

async function hunksOf({ repo, store }: ReviewSource, from: string, to: string): Promise<Hunk[]> {
	const plain = ["--no-color", "--no-ext-diff", "--no-textconv", "-U0", "--patience"];
	const text = await run("git", ["diff", ...plain, from, to], repo, reading(store));
	return [...text.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map((m) => ({
		old: Number(m[1]),
		olds: Number(m[2] ?? 1),
		now: Number(m[3]),
		news: Number(m[4] ?? 1),
	}));
}
