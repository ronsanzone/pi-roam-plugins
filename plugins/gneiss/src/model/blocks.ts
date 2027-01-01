// A Markdown document as blocks that know their lines, what differs between two of them, and both as elements. All HTML
// here is written here and every text in it escaped: a document is whoever's, and nothing of it runs or is fetched.
import { Marked, type Token, type Tokens } from "marked";

export type Kind =
	| "heading"
	| "paragraph"
	| "list"
	| "item"
	| "quote"
	| "table"
	| "row"
	| "code"
	| "source"
	| "codeline"
	| "rule";
/** `source`: shown as it is written, as HTML is, and what has no look of its own. */
export interface Block {
	kind: Kind;
	line: number;
	endLine: number;
	raw: string;
	kids?: Block[];
	/** What one reads, of a block that has no kids: a row has its cells, each with its own. */
	cells?: Token[][];
	text?: string;
	depth?: number;
	start?: number;
	task?: "done" | "open";
	head?: true;
	align?: (string | null)[];
}

export const isDocument = (path: string) => /\.(md|markdown|mdown)$/i.test(path);
const reader = new Marked();
const kidsOf = (t: Token): Token[] | undefined => ("tokens" in t ? t.tokens : undefined);
const linesIn = (text: string) => text.split("\n").length - 1;
const sized = (raw: string, line: number) => ({ raw, line, endLine: line + linesIn(raw.trimEnd()) });

/** Nothing where the blocks do not add up to the source, so that no line would be certain. */
export function blocksOf(source: string): Block[] | undefined {
	const text = source.replace(/\r\n/g, "\n");
	if (text.includes("\r")) return undefined;
	const front = /^---\n(?:.*\n)*?---(?:\n|$)/.exec(text)?.[0] ?? "";
	const tokens = reader.lexer(text.slice(front.length));
	if (front + tokens.map((t) => t.raw).join("") !== text) return undefined;
	const out = front ? [verbatim("source", front, 1, front.trimEnd().split("\n"), 1)] : [];
	return [...out, ...read(tokens, 1 + linesIn(front))];
}

function verbatim(kind: "code" | "source", raw: string, line: number, lines: string[], first: number): Block {
	return {
		kind,
		...sized(raw, line),
		kids: lines.map((text, i) => ({ kind: "codeline", raw: text, text, line: first + i, endLine: first + i })),
	};
}

function read(tokens: Token[], line: number): Block[] {
	const out: Block[] = [];
	for (const token of tokens) {
		const at = { ...sized(token.raw, line) };
		const first = line;
		line += linesIn(token.raw);
		switch (token.type) {
			case "space":
			case "checkbox":
				break;
			case "heading":
				out.push({ kind: "heading", ...at, cells: [token.tokens ?? []], depth: (token as Tokens.Heading).depth });
				break;
			case "hr":
				out.push({ kind: "rule", ...at });
				break;
			case "code": {
				const fenced = /^ {0,3}(`{3}|~{3})/.test(token.raw);
				out.push(
					verbatim("code", token.raw, first, (token as Tokens.Code).text.split("\n"), first + (fenced ? 1 : 0)),
				);
				break;
			}
			case "blockquote":
				out.push({ kind: "quote", ...at, kids: read(token.tokens ?? [], first) });
				break;
			case "list": {
				const list = token as Tokens.List;
				let here = first;
				const kids = list.items.map((item): Block => {
					const from = here;
					here += linesIn(item.raw);
					return {
						kind: "item",
						...sized(item.raw, from),
						kids: read(item.tokens, from),
						...(item.task ? { task: item.checked ? ("done" as const) : ("open" as const) } : {}),
					};
				});
				out.push({ kind: "list", ...at, kids, ...(list.ordered ? { start: Number(list.start) || 1 } : {}) });
				break;
			}
			case "table": {
				const table = token as Tokens.Table;
				const written = table.raw.split("\n");
				const row = (cells: Tokens.TableCell[], i: number): Block => ({
					kind: "row",
					raw: written[i] ?? "",
					line: first + i,
					endLine: first + i,
					cells: cells.map((c) => c.tokens),
					align: table.align,
				});
				const kids = [{ ...row(table.header, 0), head: true as const }, ...table.rows.map((r, i) => row(r, i + 2))];
				out.push({ kind: "table", ...at, kids });
				break;
			}
			case "paragraph":
			case "text":
				out.push({ kind: "paragraph", ...at, cells: [(token as Tokens.Text).tokens ?? [token]] });
				break;
			default:
				out.push(verbatim("source", token.raw, first, token.raw.trimEnd().split("\n"), first));
		}
	}
	return out;
}

const NAMED: Record<string, string> = {
	...{ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™" },
	...{ hellip: "…", mdash: "—", ndash: "–", larr: "←", rarr: "→", uarr: "↑", darr: "↓", times: "×", middot: "·" },
	...{ bull: "•", deg: "°", euro: "€", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", ge: "≥", le: "≤", ne: "≠" },
};
const decoded = (text: string) =>
	text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, ten, hex, name) => {
		if (name) return Object.hasOwn(NAMED, name) ? NAMED[name]! : all;
		const code = ten ? Number(ten) : Number.parseInt(hex, 16);
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
	});

/** A piece of what one reads, with the elements around it. */
interface Run {
	text: string;
	open: string;
	close: string;
}
const safe = (text: string) =>
	text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function runs(tokens: Token[], open = "", close = ""): Run[] {
	return tokens.flatMap((t): Run[] => {
		const within = (from: string, to: string) => runs(kidsOf(t) ?? [], open + from, to + close);
		const plain = (text: string, from = "", to = "") => [{ text, open: open + from, close: to + close }];
		switch (t.type) {
			case "strong":
				return within("<strong>", "</strong>");
			case "em":
				return within("<em>", "</em>");
			case "del":
				return within("<s>", "</s>");
			case "codespan":
				return plain(t.text, "<code>", "</code>");
			case "br":
				return plain("\n");
			case "link":
				return within(`<a tabindex="0" role="link" data-to="${safe(t.href)}">`, "</a>");
			case "image":
				return plain(
					decoded(t.text) || t.href,
					`<a tabindex="0" role="link" class="picture" data-to="${safe(t.href)}">`,
					"</a>",
				);
			case "html":
				return /^<br\s*\/?>$/i.test(t.raw.trim()) ? plain("\n") : plain(t.raw, '<code class="raw">', "</code>");
			case "checkbox":
				return [];
			case "escape":
				return plain(t.text);
			default:
				return kidsOf(t)?.length ? within("", "") : plain(decoded((t as Tokens.Text).text ?? t.raw));
		}
	});
}
/** What one reads of a block without kids. Cells are words apart. */
export function plainOf(block: Block): string {
	if (block.text !== undefined) return block.text;
	return (block.cells ?? [])
		.map((c) =>
			runs(c)
				.map((r) => r.text)
				.join(""),
		)
		.join("\n");
}
function addresses(block: Block): string {
	const all: string[] = [];
	const walk = (tokens: Token[]) => {
		for (const t of tokens) {
			if (t.type === "link" || t.type === "image") all.push(t.href);
			walk(kidsOf(t) ?? []);
		}
	};
	for (const cell of block.cells ?? []) walk(cell);
	return all.join("\n");
}
/** The blocks one reads words in, in order. */
export const leaves = (blocks: Block[]): Block[] => blocks.flatMap((b) => (b.kids ? leaves(b.kids) : [b]));

export interface Diff {
	state: "same" | "added" | "removed" | "changed";
	/** The block as it is, or as it was where it is gone. */
	block: Block;
	was?: Block;
	kids?: Diff[];
	/** Something in it changed that one can't read: where a link leads, or only how it is written. */
	hidden?: "address" | "markup";
}

/** Pairs what is equal in both, in order. */
function pairs(a: string[], b: string[]): [number, number][] {
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let [endA, endB] = [a.length, b.length];
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}
	const out: [number, number][] = Array.from({ length: start }, (_, i) => [i, i]);
	const [n, m] = [endA - start, endB - start];
	// Beyond this all between is shown as replaced, which is true, only less fine.
	if (n && m && n * m <= 6_000_000) {
		const wide = m + 1;
		const best = new Uint32Array((n + 1) * wide);
		for (let i = n - 1; i >= 0; i--)
			for (let j = m - 1; j >= 0; j--)
				best[i * wide + j] =
					a[start + i] === b[start + j]
						? best[(i + 1) * wide + j + 1]! + 1
						: Math.max(best[(i + 1) * wide + j]!, best[i * wide + j + 1]!);
		for (let i = 0, j = 0; i < n && j < m; )
			if (a[start + i] === b[start + j]) out.push([start + i++, start + j++]);
			else if (best[(i + 1) * wide + j]! >= best[i * wide + j + 1]!) i++;
			else j++;
	}
	for (let i = 0; i < a.length - endA; i++) out.push([endA + i, endB + i]);
	return out;
}

const wordsIn = (text: string) => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
function alike(a: Block, b: Block): number {
	const bag = (x: Block) => wordsIn(x.raw.toLowerCase()).filter((w) => /[\p{L}\p{N}]/u.test(w));
	const [one, two] = [bag(a), bag(b)];
	const left = new Map<string, number>();
	for (const w of one) left.set(w, (left.get(w) ?? 0) + 1);
	let both = 0;
	for (const w of two) {
		const n = left.get(w) ?? 0;
		if (n) both++;
		left.set(w, n - 1);
	}
	return one.length + two.length ? (2 * both) / (one.length + two.length) : 0;
}
/** An item says the same whatever its number. */
const said = (b: Block) =>
	`${b.kind} ${(b.kind === "item" ? b.raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "") : b.raw).trimEnd()} ${b.task ?? ""}`;

export function diffBlocks(old: Block[], now: Block[]): Diff[] {
	const out: Diff[] = [];
	const between = (from: Block[], to: Block[]) => {
		let next = 0;
		let fresh: Diff[] = [];
		// What went stands before what came in its place.
		const flush = (until: number) => {
			for (; next < until; next++) out.push({ state: "removed", block: from[next]! });
			out.push(...fresh);
			fresh = [];
		};
		for (const block of to) {
			let twin = -1;
			if (block.kind !== "codeline" && block.kind !== "rule") {
				let best = 0.34;
				for (let i = next; i < Math.min(from.length, next + 60); i++) {
					if (from[i]!.kind !== block.kind) continue;
					const score = alike(from[i]!, block);
					if (score > best) [best, twin] = [score, i];
				}
			}
			if (twin < 0) {
				fresh.push({ state: "added", block });
				continue;
			}
			flush(twin);
			out.push(changed(from[next++]!, block));
		}
		flush(from.length);
	};
	let [a, b] = [0, 0];
	for (const [i, j] of [...pairs(old.map(said), now.map(said)), [old.length, now.length] as [number, number]]) {
		between(old.slice(a, i), now.slice(b, j));
		// A link may be named in one place and led in another: the same words then lead elsewhere.
		if (i < old.length)
			out.push(leads(old[i]!) === leads(now[j]!) ? { state: "same", block: now[j]! } : changed(old[i]!, now[j]!));
		[a, b] = [i + 1, j + 1];
	}
	return out;
}
const leads = (b: Block) => leaves([b]).map(addresses).join("\n");
function changed(was: Block, block: Block): Diff {
	if (block.kids) {
		const marks = was.task !== block.task || was.start !== block.start;
		return {
			state: "changed",
			block,
			was,
			kids: diffBlocks(was.kids!, block.kids),
			...(marks ? { hidden: "markup" as const } : {}),
		};
	}
	const hidden =
		addresses(was) !== addresses(block) ? "address" : plainOf(was) === plainOf(block) ? "markup" : undefined;
	return { state: "changed", block, was, ...(hidden ? { hidden } : {}) };
}

/** Words in a block, from one letter to another. */
export interface Mark {
	from: number;
	to: number;
	note: string;
}
interface Cut {
	at: number;
	gone: string;
}
/** What is new in a block, and what stood there before. */
function words(was: string, now: string): { fresh: [number, number][]; cuts: Cut[] } {
	const [a, b] = [wordsIn(was), wordsIn(now)];
	const fresh: [number, number][] = [];
	const cuts: Cut[] = [];
	let at = 0;
	let [i, j] = [0, 0];
	// A space between two words that changed goes with them, or every word would be struck by itself.
	const same = pairs(a, b).filter(
		([x], k, all) => /\S/.test(a[x]!) || all[k - 1]?.[0] === x - 1 || all[k + 1]?.[0] === x + 1,
	);
	for (const [x, y] of [...same, [a.length, b.length] as [number, number]]) {
		const gone = a.slice(i, x).join("");
		const come = b.slice(j, y).join("");
		if (gone) cuts.push({ at, gone });
		if (come) fresh.push([at, at + come.length]);
		at += come.length + (b[y]?.length ?? 0);
		[i, j] = [x + 1, y + 1];
	}
	return { fresh, cuts };
}

function inline(block: Block, cell: number, was: Block | undefined, marks: Mark[]): string {
	const own = block.text !== undefined ? [{ text: block.text, open: "", close: "" }] : runs(block.cells![cell]!);
	const text = own.map((r) => r.text).join("");
	// Marks count through all cells, a line between each two.
	const before = (block.cells ?? [])
		.slice(0, cell)
		.reduce((n, c) => n + runs(c).reduce((l, r) => l + r.text.length, 1), 0);
	const old =
		was &&
		(was.cells?.length === block.cells?.length
			? runs(was.cells?.[cell] ?? [])
					.map((r) => r.text)
					.join("")
			: undefined);
	const { fresh, cuts } = old === undefined ? { fresh: [], cuts: [] } : words(old, text);
	const here = marks.map((m) => ({ ...m, from: m.from - before, to: m.to - before }));
	const edges = new Set([...fresh.flat(), ...cuts.map((c) => c.at), ...here.flatMap((m) => [m.from, m.to])]);
	let out = "";
	let at = 0;
	const cut = (where: number) => {
		for (const c of cuts) if (c.at === where) out += `<del>${safe(c.gone)}</del>`;
	};
	for (const run of own) {
		const end = at + run.text.length;
		const stops = [...new Set([at, ...[...edges].filter((e) => e > at && e < end), end])].sort((a, b) => a - b);
		for (let k = 0; k + 1 < stops.length; k++) {
			const [from, to] = [stops[k]!, stops[k + 1]!];
			cut(from);
			let piece = safe(run.text.slice(from - at, to - at));
			if (fresh.some(([a, b]) => a <= from && to <= b)) piece = `<ins>${piece}</ins>`;
			const note = here.find((m) => m.from <= from && to <= m.to);
			if (note) piece = `<mark data-note="${safe(note.note)}">${piece}</mark>`;
			out += run.open + piece + run.close;
		}
		at = end;
	}
	cut(text.length);
	return out;
}

/** A block as elements. `old`: it is of the side that was. Each knows its lines, and its words can be chosen. */
export function htmlOf({ state, block, was, kids, hidden }: Diff, marks: Map<Block, Mark[]>, old = false): string {
	const side = old || state === "removed" ? "old" : "new";
	const told = state === "same" || (state === "changed" && kids && !hidden) ? "" : ` data-d="${state}"`;
	const at = `data-s="${side}" data-l="${block.line}-${block.endLine}"${told}`;
	const note = hidden
		? `<small class="hidden">${hidden === "address" ? "Leads elsewhere now" : "Written another way"}</small>`
		: "";
	const inner = () =>
		(kids ?? block.kids!.map((b): Diff => ({ state: "same", block: b })))
			.map((k) => htmlOf(k, marks, side === "old"))
			.join("");
	const text = (cell = 0) => inline(block, cell, was, marks.get(block) ?? []);
	switch (block.kind) {
		case "heading":
			return `<h${block.depth} ${at} data-leaf>${text()}${note}</h${block.depth}>`;
		case "paragraph":
			return `<p ${at} data-leaf>${text()}${note}</p>`;
		case "rule":
			return `<hr ${at}>`;
		case "codeline":
			return `<span ${at} data-leaf>${text() || "\u200b"}</span>`;
		case "code":
		case "source":
			return `<pre ${at}${block.kind === "source" ? ' class="raw"' : ""}>${inner()}</pre>`;
		case "quote":
			return `<blockquote ${at}>${inner()}</blockquote>`;
		case "list":
			return block.start === undefined
				? `<ul ${at}>${inner()}</ul>`
				: `<ol ${at} start="${block.start}">${inner()}</ol>`;
		case "item":
			return `<li ${at}${block.task ? ` data-task="${block.task}"` : ""}>${inner()}${note}</li>`;
		case "table":
			return `<div class="wide" ${at}><table>${inner()}</table></div>`;
		case "row": {
			const cell = block.head ? "th" : "td";
			return `<tr ${at} data-leaf>${block
				.cells!.map(
					(_, i) =>
						`<${cell}${block.align?.[i] ? ` data-align="${block.align[i]}"` : ""}>${text(i)}${i === block.cells!.length - 1 ? note : ""}</${cell}>`,
				)
				.join("")}</tr>`;
		}
	}
}

/** Words as one search term: how lines break in them, and between blocks, does not count. */
const term = (text: string) =>
	new RegExp(
		text
			.replace(/\u200b/g, "")
			.trim()
			.split(/\s+/)
			.map((w) => w.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&"))
			.join("\\s+"),
		"g",
	);
/** Where chosen words are: in which blocks, and from where to where. `nth`: of several alike in these lines, from 0. */
export function locate(
	blocks: Block[],
	{ line, endLine, words, nth = 0 }: { line: number; endLine: number; words: string; nth?: number },
): Map<Block, [number, number]> | undefined {
	if (!words.trim()) return undefined;
	const parts = leaves(blocks).filter((b) => b.endLine >= line && b.line <= endLine && b.kind !== "rule");
	const texts = parts.map(plainOf);
	const hits = [...texts.join("\n").matchAll(term(words))];
	const hit = hits[nth] ?? hits.at(-1);
	if (!hit) return undefined;
	const [from, to] = [hit.index, hit.index + hit[0].length];
	const out = new Map<Block, [number, number]>();
	let at = 0;
	for (const [i, text] of texts.entries()) {
		const [a, b] = [Math.max(from, at) - at, Math.min(to, at + text.length) - at];
		if (a < b) out.set(parts[i]!, [a, b]);
		at += text.length + 1;
	}
	return out;
}
/** The lines of the one place in a whole document that says this. */
export function onlyPlace(blocks: Block[], words: string): { line: number; endLine: number } | undefined {
	if (words.replace(/\s/g, "").length < 16) return undefined;
	const all = { line: 1, endLine: Number.MAX_SAFE_INTEGER, words };
	const count = [...leaves(blocks).map(plainOf).join("\n").matchAll(term(words))].length;
	const found = count === 1 ? [...locate(blocks, all)!.keys()] : [];
	return found.length ? { line: found[0]!.line, endLine: found.at(-1)!.endLine } : undefined;
}
export const occurrences = (text: string, words: string) => [...text.matchAll(term(words))].length;
