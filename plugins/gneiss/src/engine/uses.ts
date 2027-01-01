// Who uses what changed, on lines the change did not touch. Plain reading of the code, without a model.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Touched, Use, Uses } from "../model/findings.ts";
import type { ReviewSource, Sym } from "../model/types.ts";
import { reviewOf } from "./desk.ts";
import { join as leadsTo, stem } from "./facts.ts";
import { CACHE, piped, run } from "./git.ts";
import { type FilePatch, langOf, toolWrote } from "./patch.ts";
import { keyOf, reading } from "./store.ts";
import { outline } from "./symbols.ts";

/** Counts up when something else is looked for, so that it is looked for again. */
const VERSION = "uses3";
/** A file longer than this is data, or written by a tool. */
const LONG = 400_000;
const SHOWN = 60;
const FAMILY = (lang: string) => (/^(tsx|javascript)$/.test(lang) ? "typescript" : lang);

const quoteFor = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const whole = (words: string[]) => new RegExp(`(?<![\\w$])(?:${words.map(quoteFor).join("|")})(?![\\w$])`);

/**
 * What of a list, a type or a set of settings changed, where all that did is entries of it: who uses the list is not
 * who uses the one that went. Nothing when something else in it changed too.
 */
export function entriesOf(symbol: Sym, patch: FilePatch): { gone: string[]; changed: string[] } | undefined {
	if (symbol.kind === "function" || symbol.kind === "method") return undefined;
	if (symbol.change === "removed") return undefined;
	const name = (line: string): string | undefined => {
		const text = line.trim().replace(/^(readonly|static|public|private)\s+/, "");
		if (!text || /^(\/\/|\/?\*|#)/.test(text)) return "";
		// `| "x"`, `"x",`, `x: …`, `x,`, `x?: …`, `X = 1,`
		const word = text.match(/^\|?\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$]*))\s*(?:[,;?:=|]|$)/);
		return word?.[1] ?? word?.[2] ?? word?.[3];
	};
	const was = new Set<string>();
	const is = new Set<string>();
	let [old, now] = [0, 0];
	// The old one's lines have no numbers here: what goes is beside what stays, so the nearest new line tells where it is.
	for (const line of patch.text.split("\n")) {
		const at = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
		if (at) {
			[old, now] = [Number(at[1]), Number(at[2])];
			continue;
		}
		if (!old && !now) continue;
		// Its first line declares it, and says nothing of an entry.
		const inside = now > symbol.line && now <= symbol.endLine;
		if (line[0] === "+") {
			if (inside) {
				const one = name(line.slice(1));
				if (one === undefined) return undefined;
				if (one) is.add(one);
			} else if (now === symbol.line) return undefined;
			now++;
		} else if (line[0] === "-") {
			if (inside) {
				const one = name(line.slice(1));
				if (one === undefined) return undefined;
				if (one) was.add(one);
			}
			old++;
		} else if (line[0] !== "\\") {
			old++;
			now++;
		}
	}
	if (!was.size && !is.size) return undefined;
	return { gone: [...was].filter((w) => !is.has(w)), changed: [...was].filter((w) => is.has(w)) };
}

/** `from a.b import c as d`, which the parser for names leaves out. */
function pythonImports(text: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const [, from, names] of text.matchAll(/^[ \t]*from\s+(\S+)\s+import\s+(\([^)]*\)|[^\n]+)/gm))
		for (const one of names!.replace(/[()\n\\]|#.*/g, " ").split(",")) {
			const words = one.trim().split(/\s+/);
			if (words[0]) out.set(words[2] ?? words[0], from!);
		}
	return out;
}
const inPython = (symbol: Sym, path: string, from: string): boolean => {
	const stem = symbol.path.replace(/(\/__init__)?\.py$/, "");
	if (!from.startsWith(".")) return stem.endsWith(from.replaceAll(".", "/"));
	const up = from.match(/^\.+/)![0].length;
	const folder = path.split("/").slice(0, -up);
	const rest = from.slice(up).replaceAll(".", "/");
	return stem === [...folder, ...(rest ? [rest] : [])].join("/");
};

/**
 * Which of several things of one name a file means. Over a whole repository a name alone says too little: an import has to
 * lead there, or the language lets a folder see its own.
 */
function meant(named: Sym[], path: string, from: string | undefined, member: boolean): Sym | undefined {
	if (member) return undefined;
	const open = named.filter((s) => s.kind !== "method");
	const here = open.find((s) => s.path === path);
	// Gone from here and brought in from elsewhere by now, it is that one.
	if (here && !(here.change === "removed" && from !== undefined)) return here;
	if (from?.startsWith(".")) {
		const to = leadsTo(path, from);
		return open.find((s) => stem(s.path) === to || s.path.startsWith(`${to}/`));
	}
	if (from) {
		const bits = stem(from.replace(/^[@~]\//, "").replace(/\.js$/, ".ts")).split("/");
		const last = from.startsWith("@") && !from.startsWith("@/") ? bits.slice(1) : bits;
		return last.length
			? open.find((s) => s.exported && `/${stem(s.path)}/`.includes(`/${last.join("/")}/`))
			: undefined;
	}
	const folder = (p: string) => p.split("/").slice(0, -1).join("/");
	return /\.(go|java)$/.test(path) ? open.find((s) => folder(s.path) === folder(path)) : undefined;
}

/** Where a name comes from that is another one there: `import { a as name } from "…"`. */
const broughtAs = (text: string, name: string) =>
	text.match(new RegExp(`import\\s[^;]*?\\bas\\s+${quoteFor(name)}\\b[^;]*?from\\s*["']([^"']+)`))?.[1];

async function* textsOf(
	source: ReviewSource,
	files: [id: string, path: string][],
): AsyncGenerator<[string, () => string, string]> {
	const env = { ...reading(source.store), GIT_NO_LAZY_FETCH: "1" };
	for (let i = 0; i < files.length; i += 1500) {
		const some = files.slice(i, i + 1500);
		const all = await piped("git", ["cat-file", "--batch", "--buffer"], {
			...{ cwd: source.repo, env, input: some.map(([id]) => `${id}\n`).join("") },
		});
		let at = 0;
		for (const [, path] of some) {
			const eol = all.indexOf(10, at);
			if (eol < 0) break;
			const size = Number(all.toString("latin1", at, eol).split(" ")[2]);
			at = eol + 1;
			if (Number.isNaN(size)) continue;
			const from = at;
			yield [path, () => all.toString("utf8", from, from + size), all.toString("latin1", from, from + size)];
			at += size + 1;
		}
	}
}

/** Looked for once for the same code. */
export async function usesOf(id: string): Promise<Uses> {
	const { review, patches } = await reviewOf(id);
	const { source } = review;
	const at = join(CACHE, "reviews", `${keyOf(source.repo, source.base, source.tree)}.${VERSION}.json`);
	const known = await readFile(at, "utf8").catch(() => undefined);
	if (known) return JSON.parse(known) as Uses;
	const found = await look(source, review.facts.symbols, patches);
	// With files still to come it is looked for again.
	if (!found.lacking) await writeFile(at, JSON.stringify(found));
	return found;
}

async function look(source: ReviewSource, symbols: Sym[], patches: FilePatch[]): Promise<Uses> {
	const byPath = new Map(patches.map((p) => [p.file.path, p]));
	/** Shown by its entries where only those changed; `inside`: the same to those who use it, and it works differently. */
	const wanted = new Map<Sym, { why: Touched["why"]; entries?: string[]; gone?: string[] }>();
	for (const s of symbols) {
		if (s.change === "same" || s.change === "added" || s.name.length < 3) continue;
		// Of `x.list()` nobody knows whose it is.
		if (s.kind === "method" || s.id.split("#")[1]!.includes(".")) continue;
		const patch = byPath.get(s.path);
		if (!patch || patch.file.noise) continue;
		const entries = entriesOf(s, patch);
		if (entries) {
			const all = [...entries.gone, ...entries.changed].filter((e) => e.length > 1);
			if (all.length) wanted.set(s, { why: "contract", entries: all, gone: entries.gone });
			continue;
		}
		wanted.set(s, { why: s.change === "removed" ? "gone" : s.sigOld !== s.sigNew ? "contract" : "inside" });
	}
	if (!wanted.size) return { groups: [], files: 0 };

	const list = await run("git", ["ls-tree", "-r", "-z", source.tree], source.repo, reading(source.store));
	const files: [string, string][] = [];
	for (const row of list.split("\0")) {
		const [what, path] = row.split("\t");
		if (!path) continue;
		const [mode, type, blob] = what!.trim().split(/\s+/);
		const lang = langOf(path);
		if (type !== "blob" || mode === "120000" || !lang || toolWrote(path)) continue;
		files.push([blob!, path]);
	}
	const names = new Set([...wanted.keys()].map((s) => s.name));
	const entries = new Set([...wanted.values()].flatMap((w) => w.entries ?? []));
	/** A word of its own, such as `dashboard:read`, is that entry wherever it stands; one like `name` only beside its list. */
	const telling = (entry: string) =>
		entry.length > 5 && /[^a-z]/.test(entry) && /[a-z0-9][_:./-][a-z0-9]|[a-z0-9][A-Z]/i.test(entry);
	const words = [...entries].filter(telling);
	// A first look by letters alone: with more asked of it, this takes minutes in a large repository.
	const any = new RegExp([...names, ...words].map(quoteFor).join("|"));
	const some = words.length ? new RegExp(words.map(quoteFor).join("|")) : undefined;
	/** What an import of its file has to say: the file's name, or its folder's. */
	const hints = [...wanted.keys()].map((s) => {
		const bits = stem(s.path).split("/");
		return { s, says: bits.slice(-2).filter((b) => b.length > 1) };
	});
	// Two things of one name: the import says which, so those that are new are known here too.
	const all = symbols.filter((s) => names.has(s.name));
	const uses = new Map<Sym, Map<string, Use[]>>();
	const keep = (s: Sym, entry: string, use: Use) => {
		const of = uses.get(s) ?? uses.set(s, new Map()).get(s)!;
		(of.get(entry) ?? of.set(entry, []).get(entry)!).push(use);
	};
	const handed = new Set<Sym>();
	let read = 0;
	for await (const [path, decoded, letters] of textsOf(source, files)) {
		read++;
		if (letters.length > LONG || !any.test(letters)) continue;
		const near = hints.some(
			({ s, says }) =>
				letters.includes(s.name) &&
				(s.path === path || /\.(go|java|rs)$/.test(path) || says.some((w) => letters.includes(w))),
		);
		if (!near && !some?.test(letters)) continue;
		const text = decoded();
		// Gone from here, and still handed on from here: nobody who brings it in from this file loses it.
		for (const [s, what] of wanted)
			if (
				what.why === "gone" &&
				s.path === path &&
				new RegExp(`export\\s*(type\\s*)?\\{[^}]*\\b${quoteFor(s.name)}\\b`).test(text)
			)
				handed.add(s);
		const lang = langOf(path)!;
		const tree = near
			? await outline(lang, text, names).catch(() => null)
			: { decls: [], refs: [], imports: new Map() };
		if (!tree) continue;
		const added = new Set(byPath.get(path)?.added ?? []);
		const lines = text.split("\n");
		const python = lang === "python" ? pythonImports(text) : undefined;
		const kin = all.filter((s) => FAMILY(langOf(s.path) ?? "") === FAMILY(lang));
		const test = byPath.get(path)?.file.test ?? TESTS.test(path);
		const use = (line: number): Use => {
			const holder = tree.decls.findLast((d) => line >= d.line && line <= d.endLine)?.qual;
			return {
				...{ path, line, text: lines[line - 1]!.trim().slice(0, 200) },
				...(holder ? { in: holder } : {}),
				...(test ? { test: true as const } : {}),
			};
		};
		/** The lines around each name of a list or a type: a plain word is its entry only there. */
		const here = new Map<Sym, [number, number][]>();
		const seen = new Set<string>();
		for (const ref of tree.refs) {
			const named = kin.filter((s) => s.name === ref.name);
			if (!named.length) continue;
			const from = python?.get(ref.name);
			const target = python
				? named.find((s) =>
						s.path === path ? s.kind !== "method" && !ref.member : from && inPython(s, path, from),
					)
				: meant(named, path, tree.imports.get(ref.name) ?? broughtAs(text, ref.name), ref.member);
			if (!target) continue;
			const holder = tree.decls.findLast((d) => ref.line >= d.line && ref.line <= d.endLine);
			(here.get(target) ?? here.set(target, []).get(target)!).push([
				holder?.line ?? ref.line,
				holder?.endLine ?? ref.line,
			]);
			const what = wanted.get(target);
			if (!what || what.entries || added.has(ref.line)) continue;
			// Where it stands itself, and where it is only brought in.
			const own = tree.decls.some(
				(d) =>
					d.name === ref.name &&
					d.line <= ref.line &&
					ref.line <= d.endLine &&
					path === target.path &&
					d.line === ref.line,
			);
			if (own || /^\s*(import|from|export\s*\{|export\s*\*)\b/.test(lines[ref.line - 1]!)) continue;
			const key = `${target.id} ${ref.line}`;
			if (seen.has(key)) continue;
			seen.add(key);
			keep(target, "", use(ref.line));
		}
		for (const [s, { entries }] of wanted) {
			if (!entries || (!here.has(s) && FAMILY(langOf(s.path) ?? "") !== FAMILY(lang))) continue;
			for (const entry of entries) {
				const known = telling(entry);
				if (!here.has(s) && !known) continue;
				const word = whole([entry]);
				const named = new RegExp(`(\\.${quoteFor(entry)}(?![\\w$]))|(["'\`]${quoteFor(entry)}["'\`])`);
				lines.forEach((line, i) => {
					const n = i + 1;
					if (added.has(n) || line.length > 2000 || /^\s*(\/\/|\/?\*|#)/.test(line)) return;
					if (!word.test(line) || !named.test(line)) return;
					if (s.path === path && n >= s.line && n <= s.endLine) return;
					if (!known && !here.get(s)!.some(([a, b]) => n >= a && n <= b)) return;
					keep(s, entry, use(n));
				});
			}
		}
	}
	const WHY = { gone: 0, entry: 1, contract: 2, inside: 3 };
	const groups = [...uses].flatMap(([s, of]) =>
		(handed.has(s) ? [] : [...of]).map(([entry, list]): Touched => {
			const code = [...list].sort((a, b) => Number(a.test ?? false) - Number(b.test ?? false));
			const patch = byPath.get(s.path)!;
			return {
				...{
					id: `${s.id}${entry && ` ${entry}`}`,
					symbol: s.id,
					name: s.name,
					why: wanted.get(s)!.gone?.includes(entry) ? "entry" : wanted.get(s)!.why,
					path: s.path,
				},
				...{ line: s.line, side: s.change === "removed" ? ("old" as const) : ("new" as const) },
				...(entry ? { entry } : {}),
				...(patch.file.oldPath && s.change === "removed" ? { path: patch.file.oldPath } : {}),
				...{ uses: code.slice(0, SHOWN), count: list.length, tests: list.filter((u) => u.test).length },
			};
		}),
	);
	return {
		files: read,
		groups: groups.sort((a, b) => WHY[a.why] - WHY[b.why] || b.count - b.tests - (a.count - a.tests)),
		...(read < files.length ? { lacking: files.length - read } : {}),
	};
}
const TESTS =
	/(^|\/)(tests?|__tests__|e2e|spec)\/|[._-](test|spec)\.[a-z]+$|_test\.(go|py)$|(^|\/)(test_[^/]+|conftest)\.py$/;
