import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Film } from "../model/film.ts";
import type { Kept as KeptMarks, Note } from "../model/marks.ts";
import { NOTHING, type Since, type Step, UNKNOWN } from "../model/seen.ts";
import type { StandingTour, Tour } from "../model/tour.ts";
import type { Atlas, Facts, FileChange, Review, ReviewSource } from "../model/types.ts";
import type { Care } from "../model/way.ts";
import { atlasFromCode } from "./atlas-code.ts";
import { ATLAS_SCHEMA, checkAtlas, type Drawn, digest } from "./atlas-model.ts";
import { checkClaims, type Said } from "./claims.ts";
import { readFacts } from "./facts.ts";
import { checkFilm, FILM_SCHEMA } from "./film.ts";
import { careOf } from "./first.ts";
import { type Followed, follow, type Lines } from "./follow.ts";
import {
	CACHE,
	EMPTY_TREE,
	git,
	patchBetween,
	type RawChange,
	readFiles,
	readPatch,
	readRaw,
	resolveSource,
} from "./git.ts";
import { type FilePatch, splitPatch } from "./patch.ts";
import { type Asked, newSince } from "./seen.ts";
import { misshapen } from "./shape.ts";
import { blobOf, contents, freeze, hold, keyOf as key, modeOf, tend } from "./store.ts";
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
/** Where maps, tours and explainers of a review are: what one looks at alone has its own. The names after the first are read, not written. */
const shelves = ({ place, was, scope }: ReviewSource): string[] =>
	scope.kind === "all" ? [place, ...was] : [key(place, scope.kind === "commit" ? scope.commit : scope.kind)];
async function shelved<T>(source: ReviewSource, what: string): Promise<T | null> {
	for (const shelf of shelves(source)) {
		const found = await load<T>(file(shelf, what));
		if (found) return found;
	}
	return null;
}
interface Kept {
	code: string;
	review: Review;
	patches: FilePatch[];
}
const kept = new Map<string, Kept>();
const file = (id: string, what: string) => join(CACHE, "reviews", `${id}.${what}.json`);
/** Counts up when the engine reads something else out of the same code, so that it is read again. */
const FACTS = "facts4";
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
const DAY = 86_400_000;
/** What can be read again goes after a week unused. Maps, tours, explainers and notes stay. */
async function prune(): Promise<void> {
	const folder = join(CACHE, "reviews");
	for (const name of await readdir(folder)) {
		if (!/\.(facts\d*|uses\d*|review)\.json/.test(name)) continue;
		const at = await stat(join(folder, name)).catch(() => null);
		// An older version's too: read marks it kept are matched with the code in them.
		if (at && Date.now() - at.mtimeMs > 7 * DAY) await rm(join(folder, name), { force: true });
	}
}

/** The map of this code; else the one drawn at its place before, while it still knows most of the files. */
async function mapOf(
	code: string,
	source: ReviewSource,
	facts: Facts,
): Promise<{ atlas: Atlas; older: boolean } | null> {
	const exact = await load<Drawn>(file(code, "atlas"));
	const drawn = exact ?? (await shelved<Drawn>(source, "atlas"));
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
	const map = await mapOf(code, source, read.facts);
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
): Promise<{ review: Review; drawn: boolean; film: Film | null; tour: StandingTour | null; care: Care[] }> {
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
	const id = key(code, source.kind, source.base, source.head ?? "", source.label, JSON.stringify(source.scope));
	const { place } = source;
	const before = await load<Read>(file(code, FACTS));
	const { facts, patches } = before ?? (await read(source, patch));
	lap("read code");
	const map = await mapOf(code, source, facts);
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
	await tend(source.store, place);
	const care = source.kind === "whole" ? [] : careOf(facts, patches);
	return { review, drawn: map !== null, film: await filmOf(id), tour: await tourOf(id), care };
}

/** What the code of a review is now, without reading it: another answer means it changed. */
export async function peek(repo: string, spec: string): Promise<string> {
	return stateOf(await resolveSource(repo, spec));
}
const stateOf = ({ base, tree }: ReviewSource) => `${base} ${tree}`;

async function read(source: ReviewSource, patch: string): Promise<Read> {
	const patches = named(splitPatch(patch), await readRaw(source, source.base, source.tree));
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

/** Git's own names and contents for the files of a patch: the patch has both in the same order. */
function named(patches: FilePatch[], raw: RawChange[]): FilePatch[] {
	const paired = patches.length === raw.length;
	const byPath = new Map(raw.map((r) => [r.path, r]));
	patches.forEach((patch, i) => {
		const found = paired ? raw[i] : byPath.get(patch.file.path);
		if (!found) return;
		const { path, oldPath, old, now } = found;
		Object.assign(patch.file, { path, old, now }, oldPath ? { oldPath } : {});
	});
	return patches;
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
	for (const name of [code, shelves(review.source)[0]!]) await save(file(name, "atlas"), drawn);
	review.atlas = atlas;
	delete review.older;
	return atlas;
}

export async function patchesOf(id: string, paths: string[]): Promise<string[]> {
	const { patches } = await find(id);
	const texts = new Map(patches.map((p) => [p.file.path, p.text]));
	return paths.map((path) => texts.get(path) ?? "");
}

/** Both sides of a file. `from`: instead of the old one, a content that was read. */
export async function filesOf(id: string, path: string, from?: string): Promise<{ old: string; new: string }> {
	const { review, patches } = await find(id);
	const { source } = review;
	const patch = patches.find((p) => p.file.path === path);
	if (!patch) throw new Error(`${path} is not in this change`);
	const was = patch.file.oldPath ?? path;
	const [old, now] = await Promise.all([
		from === undefined ? readFiles(source, source.base, [was]) : contents(source.repo, source.store, [plain(from)]),
		readFiles(source, source.tree, [path]),
	]);
	return {
		old: (from === undefined ? old.get(was) : old.get(plain(from)))?.toString() ?? "",
		new: now.get(path) ?? "",
	};
}
/** It comes from the page: an id, and nothing else git would take for one. */
const plain = (content: string) => {
	const blob = blobOf(content);
	if (!/^([0-9a-f]{40}|[0-9a-f]{64}|0)$/.test(blob)) throw new Error("No such content.");
	return blob;
};

/** What of a review was read, by now. */
export async function since(id: string, asked: Asked): Promise<Record<string, Since>> {
	const { review } = await find(id);
	return newSince(review.source, review.facts.files, asked);
}

/** Keeps what people read of these files. A folder in git is another repository's commit: there is nothing to keep. */
export async function holdFiles(id: string, paths: string[]): Promise<void> {
	const { review } = await find(id);
	const wanted = new Set(paths);
	await hold(
		review.source.repo,
		review.source.store,
		review.place,
		review.facts.files.filter((f) => wanted.has(f.path)).flatMap(held),
	);
}
const held = ({ old, now }: FileChange) =>
	[old, now].flatMap((c) => (c && c !== NOTHING && modeOf(c) !== "160000" ? [blobOf(c)] : []));

/** Keeps contents a note was written on. */
export async function holdContents(id: string, contents: string[]): Promise<void> {
	const { review } = await find(id);
	const { repo, store } = review.source;
	await hold(repo, store, review.place, contents.filter((c) => c !== NOTHING && modeOf(c) !== "160000").map(plain));
}
export async function followed(id: string, notes: { id: string; anchor: Lines }[]): Promise<Record<string, Followed>> {
	const { review } = await find(id);
	return follow(review.source, review.facts.files, notes);
}
/** What a round sends back, kept to hold the answer against. */
export async function freezeRound(id: string, key: string): Promise<string> {
	const { review } = await find(id);
	if (!/^[0-9a-f-]{8,40}$/.test(key)) throw new Error("No such round.");
	await freeze(review.source, review.place, key, review.facts.files);
	return stateOf(review.source);
}
export async function claimsOf(
	id: string,
	key: string,
	notes: Note[],
	said: Said[],
): Promise<Awaited<ReturnType<typeof checkClaims>> & { code: string }> {
	const { review, patches } = await find(id);
	return { ...(await checkClaims(review, patches, key, notes, said)), code: stateOf(review.source) };
}

/**
 * What read marks of version 0.1 (`path@hash of its patch`) say today: the contents they were of, where the change still
 * has them or a state of it in the cache does. Any other says that the file was read once, and nothing more.
 */
export async function translate(id: string, keys: string[]): Promise<Omit<Step, "place" | "at">[]> {
	const { review } = await find(id);
	const { source } = review;
	const wanted = new Set(keys);
	const found = new Map<string, Omit<Step, "place" | "at">>();
	const take = (files: FileChange[]) => {
		for (const { path, hash, old, now } of files)
			if (old && now && wanted.has(`${path}@${hash}`)) found.set(`${path}@${hash}`, { path, from: old, to: now });
	};
	take(review.facts.files);
	// That version looked at the uncommitted work alone, or at the commits alone.
	if (source.kind !== "whole" && source.kind !== "pr" && source.head === null) {
		const head = await git(source.repo, "rev-parse", "--verify", "--quiet", "HEAD").catch(() => "");
		if (head.trim())
			for (const [from, to] of [
				[source.base, head.trim()],
				[head.trim(), source.tree],
			] as const) {
				const patches = splitPatch(await patchBetween(source, from, to));
				take(named(patches, await readRaw(source, from, to)).map((p) => p.file));
			}
	}
	if (found.size < wanted.size)
		for (const name of await readdir(join(CACHE, "reviews")).catch(() => [])) {
			if (!name.endsWith(".review.json")) continue;
			const opened = await load<Opened>(join(CACHE, "reviews", name));
			if (!opened || !source.was.includes(opened.place)) continue;
			const read = await load<Read>(file(opened.code, "facts3"));
			for (const { file: f, text } of read?.patches ?? []) {
				const k = `${f.path}@${f.hash}`;
				const ids = text.match(/^index ([0-9a-f]+)\.\.([0-9a-f]+)(?: (\d+))?$/m);
				const modes = [text.match(/^old mode (\d+)$/m)?.[1], text.match(/^new mode (\d+)$/m)?.[1]];
				if (!wanted.has(k) || found.has(k) || !ids) continue;
				const one = ids[3] ?? text.match(/^(?:new|deleted) file mode (\d+)$/m)?.[1];
				const content = (blob: string, mode = one) =>
					/^0+$/.test(blob) ? NOTHING : !mode || mode === "100644" ? blob : `${blob}:${mode}`;
				found.set(k, { path: f.path, from: content(ids[1]!, modes[0]), to: content(ids[2]!, modes[1]) });
			}
		}
	await hold(
		source.repo,
		source.store,
		review.place,
		[...found.values()].flatMap(({ from, to }) => held({ old: from, now: to } as FileChange)),
	);
	const unknown = new Set(keys.filter((k) => !found.has(k)).map((k) => k.slice(0, k.lastIndexOf("@"))));
	return [...found.values(), ...[...unknown].map((path) => ({ path, from: UNKNOWN, to: UNKNOWN }))];
}

/** Keeps an explainer's script, or says what is wrong with it. */
export async function keepFilm(id: string, film: Film): Promise<string[]> {
	const { review } = await find(id);
	const wrong = checkFilm(film, review);
	if (wrong.length === 0) await save(file(shelves(review.source)[0]!, "film"), film);
	return wrong;
}

/** The explainer. `older`: the code it is about changed, and not all it shows is there. */
export async function filmOf(id: string): Promise<Film | null> {
	const { review } = await find(id);
	const film = await shelved<Film>(review.source, "film");
	if (!film) return null;
	if (checkFilm(film, review).length === 0) return film;
	if (misshapen(film, FILM_SCHEMA).length) return null;
	// What it tells stands; what it leads to is no more than what is still there.
	const parts = new Set(review.atlas.parts.map((p) => p.id));
	const code = new Set([...review.facts.files.map((f) => f.path), ...review.facts.symbols.map((s) => s.id)]);
	return {
		...film,
		parts: film.parts.filter((p) => parts.has(p)),
		scenes: film.scenes.map((s) => ({ ...s, sources: s.sources.filter((c) => code.has(c)) })),
		look: film.look.filter((l) => parts.has(l.part)),
		older: true,
	};
}

/** Keeps a tour, or says what in it is not there. */
export async function keepTour(id: string, tour: Tour): Promise<Astray[]> {
	const { review, patches } = await find(id);
	const wrong = checkTour(tour, review, patches);
	if (wrong.length === 0) {
		const places = new Set(tour.chapters.flatMap((c) => c.code.map((p) => p.file)));
		const of = Object.fromEntries(
			review.facts.files.flatMap((f) => (f.now && places.has(f.path) ? [[f.path, f.now]] : [])),
		);
		await save(file(shelves(review.source)[0]!, "tour"), { ...tour, of });
	}
	return wrong;
}

/**
 * A tour an agent hands in, or then the places in it that were wrong. Answers what is still wrong; what stays wrong the
 * second time is left out, and the rest is kept.
 */
export async function handInTour(id: string, given: { tour: Tour } | { places: Mended[] }): Promise<string[]> {
	const { review, patches } = await find(id);
	const draft = file(shelves(review.source)[0]!, "tour-draft");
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

/** The tour, and where the code moved on after it was written. */
export async function tourOf(id: string): Promise<StandingTour | null> {
	const { review, patches } = await find(id);
	const tour = await shelved<Tour & { of?: Record<string, string> }>(review.source, "tour");
	if (!tour) return null;
	const astray = checkTour(tour, review, patches);
	const now = new Map(review.facts.files.map((f) => [f.path, f.now]));
	const later = tour.of ? new Set<string>() : await changedAfter(review.source, tour);
	const moved = tour.chapters.flatMap((c, chapter) =>
		astray.some((a) => a.chapter === chapter) ||
		c.code.some((p) => later.has(p.file) || (tour.of?.[p.file] !== undefined && tour.of[p.file] !== now.get(p.file)))
			? [chapter]
			: [],
	);
	return { ...tour, moved, gone: [...new Set(astray.map((a) => `${a.chapter} ${a.place}`))] };
}

/** A tour of 0.1 does not say what code it was written on, only when: files of it that were committed or written later. */
async function changedAfter(source: ReviewSource, tour: Tour): Promise<Set<string>> {
	const files = new Set(tour.chapters.flatMap((c) => c.code.map((p) => p.file)));
	const at = await Promise.all(shelves(source).map((s) => stat(file(s, "tour")).catch(() => null)));
	const written = at.find((s) => s !== null)?.mtimeMs;
	if (written === undefined) return new Set();
	const since = `--since=${new Date(written).toISOString()}`;
	const range = source.base === EMPTY_TREE ? (source.head ?? "HEAD") : `${source.base}..${source.head ?? "HEAD"}`;
	const log = await git(source.repo, "log", since, "--format=", "--name-only", "-z", range).catch(() => "");
	const out = new Set(
		log
			.split("\0")
			.map((p) => p.trim())
			.filter((p) => files.has(p)),
	);
	if (source.head === null)
		for (const path of files) {
			const info = await stat(join(source.repo, path)).catch(() => null);
			if (info && info.mtimeMs > written) out.add(path);
		}
	return out;
}

/** For notes kept here before Pi kept them. */
export const marksOf = async (place: string) =>
	(await load<KeptMarks>(file(place, "marks"))) ?? { read: [], notes: [] };
export const reviewOf = async (id: string) => find(id);
