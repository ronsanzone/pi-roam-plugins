import type { Atlas, Change, Facts, FileChange, Layer, Link, Part, ReviewSource, Sym } from "../model/types.ts";

const weight = (f: FileChange) => (f.noise ? 0 : f.add + f.del) + 1;

interface Dir {
	path: string;
	dirs: Map<string, Dir>;
	files: FileChange[];
	weight: number;
}

/** A map without a model: folders as parts, the calls between them as links, who calls whom as the height. */
export function atlasFromCode(source: ReviewSource, facts: Facts): Atlas {
	const root: Dir = { path: "", dirs: new Map(), files: [], weight: 0 };
	for (const file of facts.files) {
		let dir = root;
		dir.weight += weight(file);
		for (const bit of file.path.split("/").slice(0, -1)) {
			let next = dir.dirs.get(bit);
			if (!next) {
				next = { path: dir.path ? `${dir.path}/${bit}` : bit, dirs: new Map(), files: [], weight: 0 };
				dir.dirs.set(bit, next);
			}
			dir = next;
			dir.weight += weight(file);
		}
		dir.files.push(file);
	}

	// Open the heaviest folder until there are enough parts to tell apart, and few enough to take in.
	const parts: Dir[] = [root];
	while (parts.length < 14) {
		const open = parts
			.filter((d) => d.dirs.size > 0)
			.sort((a, b) => b.weight - a.weight)
			.find((d) => parts.length - 1 + d.dirs.size + (d.files.length ? 1 : 0) <= 20);
		if (!open) break;
		parts.splice(parts.indexOf(open), 1);
		if (open.files.length)
			parts.push({ ...open, dirs: new Map(), weight: open.files.reduce((n, f) => n + weight(f), 0) });
		parts.push(...open.dirs.values());
	}

	// A change inside one flat folder: its heaviest files stand for themselves.
	while (parts.length < 10) {
		const flat = parts
			.filter((d) => d.dirs.size === 0 && d.files.filter((f) => !f.noise && !f.test).length > 1)
			.sort((a, b) => b.weight - a.weight)[0];
		if (!flat) break;
		const file = flat.files.filter((f) => !f.noise && !f.test).sort((a, b) => weight(b) - weight(a))[0]!;
		parts[parts.indexOf(flat)] = {
			...flat,
			files: flat.files.filter((f) => f !== file),
			weight: flat.weight - weight(file),
		};
		parts.push({ path: file.path, dirs: new Map(), files: [file], weight: weight(file) });
	}

	const all = (d: Dir): FileChange[] => [...d.files, ...[...d.dirs.values()].flatMap(all)];
	const made: Part[] = parts.map((d) => {
		const files = all(d);
		return {
			id: d.path || "root",
			name: nameOf(d.path),
			layer: "",
			role: d.path || AT_ROOT,
			summary: "",
			change: together(files),
			files: files.map((f) => f.path),
			show: [],
		};
	});
	fillShown(facts, made);
	const links = linksBetween(facts, made).filter((l) => l.evidence > 1);
	const heights = rank(made, links);
	const count = Math.max(...heights.values()) + 1;
	const layers: Layer[] = Array.from({ length: count }, (_, i) => ({
		id: `h${i}`,
		name: i === 0 ? "Nothing here calls it" : i === count - 1 ? "Calls nothing here" : `${i} below`,
		about: "",
	}));
	for (const part of made) part.layer = `h${heights.get(part.id)}`;
	return {
		// Of several commits none has the title of them all.
		title:
			((source.scopes?.commits.length ?? 0) > 1 && source.scope.kind === "all"
				? ""
				: source.description.split("\n")[0]?.replace(/^- /, "")) || source.label,
		thesis: "",
		layers,
		parts: made,
		links,
		flows: [],
		by: "code",
	};
}

const AT_ROOT = "Files at the root";
const DULL = new Set(["src", "lib", "app", "packages", "apps", "server", "client", "internal"]);
function nameOf(path: string): string {
	const bits = path.split("/");
	const last = bits.at(-1) || AT_ROOT;
	return DULL.has(last) && bits.length > 1 ? `${bits.at(-2)}/${last}` : last;
}

export function together(files: FileChange[]): Change {
	const real = files.filter((f) => !f.noise);
	const kinds = new Set((real.length ? real : files).map((f) => f.change));
	return kinds.size === 1 ? [...kinds][0]! : "modified";
}

/** How many of a part's symbols its card has room for. */
const SHOWN = 3;
/** Where whoever drew the map named too few symbols, those most used from outside and most changed. */
export function fillShown(facts: Facts, parts: Part[]): void {
	const partOf = new Map(parts.flatMap((p) => p.files.map((f) => [f, p] as const)));
	const uses = new Map<string, number>();
	for (const { from, to } of facts.edges)
		if (partOf.get(from.split("#")[0]!) !== partOf.get(to.split("#")[0]!)) uses.set(to, (uses.get(to) ?? 0) + 1);
	const worth = (s: Sym) =>
		Math.min(120, s.add + s.del) +
		(s.exported ? 25 : 0) +
		(s.sigOld && s.sigNew && s.sigOld !== s.sigNew ? 60 : 0) +
		Math.min(8, uses.get(s.id) ?? 0) * 45;
	const byPart = Map.groupBy(
		facts.symbols.filter((s) => s.change !== "same"),
		(s) => partOf.get(s.path),
	);
	for (const part of parts) {
		const named = new Set(part.show.map((id) => id.split(/[#.]/).at(-1)));
		for (const s of (byPart.get(part) ?? []).sort((a, b) => worth(b) - worth(a))) {
			if (part.show.length >= SHOWN) break;
			if (named.has(s.name)) continue;
			named.add(s.name);
			part.show.push(s.id);
		}
	}
}

/** Every call or use that crosses from one part to another, counted. */
export function linksBetween(facts: Facts, parts: Part[]): Link[] {
	const partOf = new Map(parts.flatMap((p) => p.files.map((f) => [f, p.id] as const)));
	const counts = new Map<
		string,
		{ from: string; to: string; added: number; removed: number; same: number; names: Set<string> }
	>();
	for (const edge of facts.edges) {
		const from = partOf.get(edge.from.split("#")[0]!);
		const to = partOf.get(edge.to.split("#")[0]!);
		if (!from || !to || from === to) continue;
		const key = `${from}>${to}`;
		const at = counts.get(key) ?? { from, to, added: 0, removed: 0, same: 0, names: new Set<string>() };
		at[edge.change]++;
		if (edge.change !== "same") at.names.add(edge.to.split(/[#.]/).at(-1)!);
		counts.set(key, at);
	}
	return [...counts.values()].map(({ from, to, added, removed, same, names }) => ({
		from,
		to,
		label: "",
		change: same || (added && removed) ? "same" : added ? "added" : "removed",
		evidence: added + removed + same,
		names: [...names],
	}));
}

/** Height by who calls whom, heaviest links first and none that would close a circle; at most five floors. */
function rank(parts: Part[], links: Link[]): Map<string, number> {
	const down = new Map<string, Set<string>>(parts.map((p) => [p.id, new Set()]));
	const reaches = (from: string, to: string): boolean =>
		from === to || [...down.get(from)!].some((n) => reaches(n, to));
	for (const link of [...links].sort((a, b) => b.evidence - a.evidence)) {
		if (!reaches(link.to, link.from)) down.get(link.from)!.add(link.to);
	}
	const height = new Map<string, number>(parts.map((p) => [p.id, 0]));
	for (let pass = 0; pass < 4; pass++) {
		for (const [from, tos] of down)
			for (const to of tos) height.set(to, Math.min(4, Math.max(height.get(to)!, height.get(from)! + 1)));
	}
	// Close floors nobody is on.
	const used = [...new Set(height.values())].sort((a, b) => a - b);
	return new Map([...height].map(([id, h]) => [id, used.indexOf(h)]));
}
