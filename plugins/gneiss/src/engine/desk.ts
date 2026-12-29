import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Film } from "../model/film.ts";
import { applyMark, type MarkOp, type Marks } from "../model/marks.ts";
import type { Tour } from "../model/tour.ts";
import type { Atlas, Facts, Review, ReviewSource } from "../model/types.ts";
import { atlasFromCode } from "./atlas-code.ts";
import { ATLAS_SCHEMA, checkAtlas, type Drawn, digest } from "./atlas-model.ts";
import { readFacts } from "./facts.ts";
import { checkFilm } from "./film.ts";
import { CACHE, readFiles, readPatch, resolveSource } from "./git.ts";
import { type FilePatch, splitPatch } from "./patch.ts";
import { misshapen } from "./shape.ts";
import { type Astray, checkTour, type Mended, mend, TOUR_SCHEMA, without } from "./tour.ts";

/**
 * Reviews on this machine, by files in the cache, so that a program run once per question finds what the last one read.
 * One that stays, as the standalone server does, has them in memory as well.
 *
 * What was read out of the code goes by the code (`code`), and so does a map; which change it is, and where, by the
 * review's `id`; what people and models say about it by its `place`, which outlives commits.
 */
interface Read {
	facts: Facts;
	patches: FilePatch[];
}
/** All of a review but what `Read` has. */
interface Opened {
	code: string;
	place: string;
	source: ReviewSource;
}
interface Kept {
	code: string;
	review: Review;
	patches: FilePatch[];
}
const kept = new Map<string, Kept>();
const file = (id: string, what: string) => join(CACHE, "reviews", `${id}.${what}.json`);
/** Counts up when the engine reads something else out of the same code, so that it is read again. */
const FACTS = "facts3";
const load = <T>(path: string): Promise<T | null> =>
	readFile(path, "utf8").then(
		(t) => JSON.parse(t),
		() => null,
	);
async function save(path: string, value: unknown): Promise<void> {
	await mkdir(join(CACHE, "reviews"), { recursive: true });
	const half = `${path}.${process.pid}`;
	await writeFile(half, JSON.stringify(value));
	await rename(half, path);
}
const key = (...parts: string[]) => {
	const hash = createHash("sha256");
	for (const part of parts) hash.update(part).update("\0");
	return hash.digest("hex").slice(0, 16);
};
const DAY = 86_400_000;
/** What can be read again goes after a week unused. Maps, tours, explainers and notes stay. */
async function prune(): Promise<void> {
	const folder = join(CACHE, "reviews");
	for (const name of await readdir(folder)) {
		if (!/\.(facts\d*|review)\.json/.test(name)) continue;
		const at = await stat(join(folder, name)).catch(() => null);
		const old = /\.facts\d*\./.test(name) && !name.includes(`.${FACTS}.`);
		if (at && (old || Date.now() - at.mtimeMs > 7 * DAY)) await rm(join(folder, name), { force: true });
	}
}

/** The map of this code; else the one drawn at its place before, while it still knows most of the files. */
async function mapOf(code: string, place: string, facts: Facts): Promise<{ atlas: Atlas; older: boolean } | null> {
	const exact = await load<Drawn>(file(code, "atlas"));
	const drawn = exact ?? (await load<Drawn>(file(place, "atlas")));
	if (!drawn) return null;
	const atlas = checkAtlas(drawn, facts);
	const loose = atlas.parts.find((p) => p.id === "unplaced")?.files.length ?? 0;
	return exact || loose <= facts.files.length / 2 ? { atlas, older: !exact } : null;
}

async function find(id: string): Promise<Kept> {
	const held = kept.get(id);
	if (held) return held;
	// It comes from an agent too, and names a file.
	const opened = /^[0-9a-f]{16}$/.test(id) ? await load<Opened>(file(id, "review")) : null;
	const read = opened && (await load<Read>(file(opened.code, FACTS)));
	if (!read) throw new Error("This review is no longer in the cache. Open it again.");
	const { code, place, source } = opened;
	const map = await mapOf(code, place, read.facts);
	const review: Review = {
		id,
		place,
		source,
		facts: read.facts,
		atlas: map?.atlas ?? atlasFromCode(source, read.facts),
		timings: {},
		...(map?.older ? { older: true } : {}),
	};
	const found = { code, review, patches: read.patches };
	kept.set(id, found);
	return found;
}

/** Reads a change. `drawn`: a model's map of it is there. */
export async function open(
	repo: string,
	spec: string,
): Promise<{ review: Review; marks: Marks; drawn: boolean; film: Film | null; tour: Tour | null }> {
	const timings: Record<string, number> = {};
	let last = performance.now();
	const lap = (name: string) => {
		const now = performance.now();
		timings[name] = Math.round(now - last);
		last = now;
	};
	const source = await resolveSource(repo, spec);
	lap("find");
	const patch = await readPatch(source);
	lap("diff");
	const code = source.kind === "whole" ? key(source.repo, "whole", patch) : key(source.repo, patch);
	const id = key(code, source.kind, source.base, source.head ?? "", source.label);
	const place = key(source.repo, source.branch ?? source.label);
	const before = await load<Read>(file(code, FACTS));
	const { facts, patches } = before ?? (await read(source, patch));
	lap("read code");
	const map = await mapOf(code, place, facts);
	lap("map");
	const review: Review = {
		id,
		place,
		source,
		facts,
		atlas: map?.atlas ?? atlasFromCode(source, facts),
		timings,
		...(map?.older ? { older: true } : {}),
	};
	kept.set(id, { code, review, patches });
	if (before) await utimes(file(code, FACTS), new Date(), new Date()).catch(() => {});
	else await save(file(code, FACTS), { facts, patches } satisfies Read);
	await save(file(id, "review"), { code, place, source } satisfies Opened);
	if (!before) await prune();
	return { review, marks: await marksOf(place), drawn: map !== null, film: await filmOf(id), tour: await tourOf(id) };
}

async function read(source: ReviewSource, patch: string): Promise<Read> {
	const patches = splitPatch(patch);
	const facts = await readFacts(source, patches);
	// Nothing of it is new: it reads as code, not as additions.
	if (source.kind === "whole") {
		for (const p of patches) {
			const lines = p.file.add;
			p.text = p.text
				.replace(/^new file mode.*\n/m, "")
				.replace(/^--- \/dev\/null$/m, `--- a/${p.file.path}`)
				.replace(/^@@ -0,0 \+1(,\d+)? @@.*$/m, `@@ -1,${lines} +1,${lines} @@`)
				.replace(/^\+(?!\+\+ b\/)/gm, " ");
			p.file.change = "same";
		}
		for (const s of facts.symbols) s.change = "same";
		for (const e of facts.edges) e.change = "same";
	}
	return { facts, patches };
}

/** The change as a model reads it, to draw the map from. */
export async function describe(id: string): Promise<string> {
	const { review, patches } = await find(id);
	return digest(review.source, review.facts, patches);
}

/** Keeps the map a model drew. */
export async function keepAtlas(id: string, drawn: Drawn): Promise<Atlas> {
	const { code, review } = await find(id);
	const wrong = misshapen(drawn, ATLAS_SCHEMA);
	if (wrong.length) throw new Error(`The model's map was not whole: ${wrong[0]}`);
	const atlas = checkAtlas(drawn, review.facts);
	for (const name of [code, review.place]) await save(file(name, "atlas"), drawn);
	review.atlas = atlas;
	delete review.older;
	return atlas;
}

export async function patchesOf(id: string, paths: string[]): Promise<string[]> {
	const { patches } = await find(id);
	const texts = new Map(patches.map((p) => [p.file.path, p.text]));
	return paths.map((path) => texts.get(path) ?? "");
}

export async function filesOf(id: string, path: string): Promise<{ old: string; new: string }> {
	const { review, patches } = await find(id);
	const { repo, base, head } = review.source;
	const patch = patches.find((p) => p.file.path === path);
	if (!patch) throw new Error(`${path} is not in this change`);
	const from = patch.file.oldPath ?? path;
	const [old, now] = await Promise.all([readFiles(repo, base, [from]), readFiles(repo, head, [path])]);
	return { old: old.get(from) ?? "", new: now.get(path) ?? "" };
}

let marking: Promise<unknown> = Promise.resolve();
export function mark(place: string, op: MarkOp): Promise<Marks> {
	const done = marking.then(async () => {
		const marks = applyMark((await load<Marks>(file(place, "marks"))) ?? { read: [], notes: [] }, op);
		await save(file(place, "marks"), marks);
		return marks;
	});
	marking = done.catch(() => {});
	return done;
}

/** Keeps an explainer's script, or says what is wrong with it. */
export async function keepFilm(id: string, film: Film): Promise<string[]> {
	const { review } = await find(id);
	const wrong = checkFilm(film, review);
	if (wrong.length === 0) await save(file(review.place, "film"), film);
	return wrong;
}

/** The explainer, while it still holds for the change as it is now. */
export async function filmOf(id: string): Promise<Film | null> {
	const { review } = await find(id);
	const film = await load<Film>(file(review.place, "film"));
	return film && checkFilm(film, review).length === 0 ? film : null;
}

/** Keeps a tour, or says what in it is not there. */
export async function keepTour(id: string, tour: Tour): Promise<Astray[]> {
	const { review, patches } = await find(id);
	const wrong = checkTour(tour, review, patches);
	if (wrong.length === 0) await save(file(review.place, "tour"), tour);
	return wrong;
}

/**
 * A tour an agent hands in, or then the places in it that were wrong. Answers what is still wrong; what stays wrong the
 * second time is left out, and the rest is kept.
 */
export async function handInTour(id: string, given: { tour: Tour } | { places: Mended[] }): Promise<string[]> {
	const { review, patches } = await find(id);
	const draft = file(review.place, "tour-draft");
	if ("tour" in given) {
		const wrong = misshapen(given.tour, TOUR_SCHEMA);
		if (wrong.length) return wrong;
		const astray = await keepTour(id, given.tour);
		if (astray.length) await save(draft, given.tour);
		return astray.map((a) => `chapter ${a.chapter}, place ${a.place}: ${a.why}`);
	}
	const before = await load<Tour>(draft);
	if (!before) return ["there is no tour yet to mend: hand in `tour` first"];
	const mended = mend(before, given.places);
	await keepTour(id, without(mended, checkTour(mended, review, patches)));
	return [];
}

/** The tour, while all it points at is still there. */
export async function tourOf(id: string): Promise<Tour | null> {
	const { review, patches } = await find(id);
	const tour = await load<Tour>(file(review.place, "tour"));
	return tour && checkTour(tour, review, patches).length === 0 ? tour : null;
}

export const marksOf = async (place: string) => (await load<Marks>(file(place, "marks"))) ?? { read: [], notes: [] };
export const reviewOf = async (id: string) => find(id);
