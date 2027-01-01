import { toRead } from "./order.ts";
import type { ReadState } from "./seen.ts";
import type { FileChange, Part } from "./types.ts";

/** Files to read with care, and why, by what their changed lines do. */
export interface Care {
	files: string[];
	why: string[];
}
/** One thing to read: some files, and why now. */
export interface Stop {
	/** The same one as long as it is about the same. */
	id: string;
	name: string;
	files: string[];
	why: string[];
	/** `news`: what changed since it was read. `rest`: what no reason was found for. */
	kind: "news" | "first" | "rest";
}
/** Something kept of what fresh eyes said, the weightiest first. */
export interface Said {
	path: string;
	says: string;
}

const base = (path: string) => path.split("/").at(-1)!;
const SAID = 5;

/**
 * The one way through a change, whoever asks what comes next. What changed since it was read; then the files with
 * something kept on them; then the tour's, as it goes, or without a tour those whose code asks for care; then the rest,
 * part by part, those with a question first and then by how much there is to read.
 */
export function wayOf(given: {
	files: FileChange[];
	states: Map<string, ReadState>;
	parts: Part[];
	care: Care[];
	tour: { title: string; files: string[] }[] | undefined;
	said: Said[];
}): Stop[] {
	const { files, states, parts, care, tour, said } = given;
	const file = new Map(files.map((f) => [f.path, f]));
	const real = (path: string) => file.has(path) && !file.get(path)!.noise;
	// Two of one name are told apart by their folder.
	const names = Map.groupBy(files, (f) => base(f.path));
	const short = (path: string) =>
		names.get(base(path))!.length > 1 ? path.split("/").slice(-2).join("/") : base(path);
	const nameOf = ([one, two, ...more]: string[]) =>
		`${short(one!)}${more.length ? ` and ${more.length + 1} more` : two ? ` and ${short(two)}` : ""}`;
	const out: Stop[] = [];
	const news = files.filter((f) => states.get(f.path) === "changed").map((f) => f.path);
	if (news.length)
		out.push({
			...{ id: "news", kind: "news", files: news },
			name: "New since you read it",
			why: [nameOf(news)],
		});

	const planned: Care[] = tour
		? tour.map(({ title, files }, i) => ({ files, why: [`The tour, ${i + 1}: ${title}`] }))
		: care;
	const first: Care[] = [];
	const taken = new Map<string, Care>();
	const take = ({ files, why }: Care) => {
		const mine = files.filter((f) => real(f) && !taken.has(f));
		if (!mine.length) {
			// Two chapters on the same files are one thing to read.
			const there = files.map((f) => taken.get(f)).find((c) => c !== undefined);
			if (there) there.why.push(...why);
			return;
		}
		const one = { files: mine, why: [...why] };
		for (const f of mine) taken.set(f, one);
		first.push(one);
	};
	const spoken = [...new Set(said.map((s) => s.path))].filter(real).slice(0, SAID);
	for (const path of spoken) take({ files: [path], why: said.filter((s) => s.path === path).map((s) => s.says) });
	for (const one of planned) take(one);
	for (const { files, why } of first)
		out.push({ id: files.join("\n"), kind: "first", name: nameOf(files), files, why: [...new Set(why)] });

	const rest = parts
		.map((part) => ({ part, files: part.files.filter((f) => real(f) && !taken.has(f)) }))
		.filter((r) => r.files.length)
		.map((r) => ({ ...r, much: toRead(r.files.map((f) => file.get(f)!)) }))
		.sort((a, b) => Number(!a.part.watch) - Number(!b.part.watch) || b.much - a.much);
	for (const { part, files } of rest)
		out.push({
			...{ id: `rest ${part.id}`, kind: "rest", name: part.name, files },
			why: part.watch ? [part.watch] : [],
		});
	return out;
}

export const isRead = (stop: Stop, states: Map<string, ReadState>) => stop.files.every((f) => states.get(f) === "read");
/**
 * What to read after what is open: what is new comes first, then the next not read after it, and then from the start.
 * What is open may be a part of the map: one of whose files all are in it is not another thing to read.
 */
export function nextOn(
	way: Stop[],
	states: Map<string, ReadState>,
	from?: { id?: string | undefined; files: string[] },
): Stop | undefined {
	const open = way.filter((s) => !isRead(s, states) && !s.files.every((f) => from?.files.includes(f)));
	if (open[0]?.kind === "news") return open[0];
	const at = way.findIndex((s) => s.id === from?.id);
	return open.find((s) => way.indexOf(s) > at) ?? open[0];
}
