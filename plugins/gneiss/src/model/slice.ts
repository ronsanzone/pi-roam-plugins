import type { Place } from "./tour.ts";
import type { Sym } from "./types.ts";

/** Lines from..to of one side of a file, both included. */
export interface Range {
	from: number;
	to: number;
	old: boolean;
}

interface Line {
	text: string;
	/** The number it has on each side; for a line that is only on one, the next one's on the other. */
	o: number;
	n: number;
}

function linesOf(patch: string): { head: string[]; hunks: Line[][] } {
	const all = patch.split("\n");
	if (all.at(-1) === "") all.pop();
	const start = all.findIndex((l) => l.startsWith("@@"));
	const hunks: Line[][] = [];
	let [o, n] = [0, 0];
	for (const text of start < 0 ? [] : all.slice(start)) {
		const at = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
		if (at) {
			[o, n] = [Number(at[1]), Number(at[2])];
			hunks.push([]);
			continue;
		}
		hunks.at(-1)!.push({ text, o, n });
		if (text[0] !== "+" && text[0] !== "\\") o++;
		if (text[0] !== "-" && text[0] !== "\\") n++;
	}
	return { head: start < 0 ? all : all.slice(0, start), hunks };
}

/** The patch with only these lines of it, and what was removed or added among them. Empty when it has none of them. */
export function slicePatch(patch: string, ranges: Range[]): string {
	const { head, hunks } = linesOf(patch);
	const inside = ({ text, o, n }: Line) =>
		ranges.some(({ from, to, old }) => {
			const at = old ? o : n;
			return at >= from && at <= to + (text[0] === (old ? "+" : "-") ? 1 : 0);
		});
	const out: string[] = [];
	for (const hunk of hunks) {
		let run: Line[] = [];
		const end = () => {
			if (run.length) {
				const count = (not: string) => run.filter((l) => l.text[0] !== not && l.text[0] !== "\\").length;
				const [olds, news] = [count("+"), count("-")];
				out.push(
					`@@ -${olds ? run[0]!.o : Math.max(0, run[0]!.o - 1)},${olds} +${news ? run[0]!.n : Math.max(0, run[0]!.n - 1)},${news} @@`,
					...run.map((l) => l.text),
				);
			}
			run = [];
		};
		for (const line of hunk) inside(line) ? run.push(line) : end();
		end();
	}
	return out.length ? `${[...head, ...out].join("\n")}\n` : "";
}

/** A function's lines with the comment above it. */
export function rangeOf(patch: string, sym: Sym): Range {
	const old = sym.change === "removed";
	const above = new Map(
		linesOf(patch)
			.hunks.flat()
			.filter((l) => l.text[0] !== (old ? "+" : "-"))
			.map((l) => [old ? l.o : l.n, l.text.slice(1).trim()]),
	);
	let from = sym.line;
	while (/^(\/\/|\/\*|\*|#|--|"""|@)/.test(above.get(from - 1) ?? "")) from--;
	return { from, to: sym.endLine, old };
}

const DECLARES = (name: string) =>
	new RegExp(
		`(?:\\b(?:const|let|var|function\\*?|class|interface|type|enum|def|func|fn)\\s+(?:\\([^)]*\\)\\s*)?|^(?:async\\s+|static\\s+|private\\s+|public\\s+)*)${name.replace(/\$/g, "\\$")}\\s*[=(:<{]`,
	);
/** Where a patch declares a name that is no symbol of its file, such as a function inside another: it and what is indented under it. */
export function declared(patch: string, name: string): Range | undefined {
	const lines = linesOf(patch).hunks.flat();
	for (const old of [false, true]) {
		const side = lines.filter((l) => l.text[0] !== (old ? "+" : "-") && l.text[0] !== "\\");
		const at = side.findIndex((l) => DECLARES(name).test(l.text.slice(1).trim()));
		if (at < 0) continue;
		const number = (l: Line) => (old ? l.o : l.n);
		const depth = (l: Line) => l.text.slice(1).search(/\S/);
		let end = at;
		// To the line that closes it: the first no deeper than its own that comes after a deeper one.
		for (let i = at + 1, inside = false; i < side.length && number(side[i]!) === number(side[i - 1]!) + 1; i++) {
			const d = depth(side[i]!);
			if (d > depth(side[at]!)) inside = true;
			else if (d >= 0 && inside && /^[\])}]/.test(side[i]!.text.slice(1).trim())) {
				end = i;
				if (!/[{([]$/.test(side[i]!.text)) break;
			} else if (d >= 0 && inside) break;
			end = i;
		}
		return { from: number(side[at]!), to: number(side[end]!), old };
	}
	return undefined;
}

/** What of a file a chapter shows: the function, or as much of a long one as is about the line; and where that line is. */
export function sight(
	patch: string,
	{ line: wanted, symbol }: Pick<Place, "line" | "symbol">,
	sym: Sym | undefined,
): { patch: string; line?: number; old: boolean } {
	const range = sym ? rangeOf(patch, sym) : symbol ? declared(patch, symbol.split(".").at(-1)!) : undefined;
	const top = sym?.line ?? range?.from ?? 0;
	const lines = linesOf(patch).hunks.flat();
	const said = wanted?.trim();
	const hits = said ? lines.filter((l) => l.text.slice(1).trim() === said) : [];
	const within = (l: Line) => !range || ((range.old ? l.o : l.n) >= range.from && (range.old ? l.o : l.n) <= range.to);
	const hit = hits.find((l) => within(l) && l.text[0] !== "-") ?? hits.find(within) ?? hits[0];
	const old = hit ? hit.text[0] === "-" : range?.old === true;
	const line = hit && (old ? hit.o : hit.n);
	const LONG = 56;
	let ranges: Range[];
	if (range && range.to - range.from < LONG) ranges = [range];
	else if (line === undefined) ranges = range ? [{ ...range, from: top, to: top + LONG }] : [];
	else {
		const near = { from: line - 14, to: line + 18, old };
		// Of a long function, its first lines too: they say where this is.
		ranges =
			range && range.old === old && near.from > top + 6
				? [
						{ ...range, from: top, to: top + 2 },
						{ ...near, to: Math.min(near.to, range.to) },
					]
				: [near];
	}
	// Outside the function the model named after all.
	if (line !== undefined && range && !within(hit!)) ranges = [{ from: line - 14, to: line + 18, old }];
	return { patch: slicePatch(patch, ranges), line, old };
}
