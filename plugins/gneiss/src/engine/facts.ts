import type { Edge, Facts, FileChange, ReviewSource, Sym } from "../model/types.ts";
import { readFiles } from "./git.ts";
import type { FilePatch } from "./patch.ts";
import { type Decl, type Outline, outline } from "./symbols.ts";

interface Side {
	outlines: Map<string, Outline>;
}

const parsed = (p: FilePatch) => p.file.lang !== undefined && !p.file.noise;

export async function readFacts(source: ReviewSource, patches: FilePatch[]): Promise<Facts> {
	const code = patches.filter(parsed);
	const [oldText, newText] = await Promise.all([
		readFiles(
			source,
			source.base,
			code.filter((p) => p.file.change !== "added").map((p) => p.file.oldPath ?? p.file.path),
		),
		readFiles(
			source,
			source.tree,
			code.filter((p) => p.file.change !== "removed").map((p) => p.file.path),
		),
	]);

	// First what is declared, then who mentions it: the second pass only looks for names that changed.
	const before = new Map<string, Decl[]>();
	const after = new Map<string, Decl[]>();
	for (const { file } of code) {
		const old = oldText.get(file.oldPath ?? file.path);
		const now = newText.get(file.path);
		if (old !== undefined) before.set(file.path, (await outline(file.lang!, old, null))?.decls ?? []);
		if (now !== undefined) after.set(file.path, (await outline(file.lang!, now, null))?.decls ?? []);
	}
	const symbols = code.flatMap((patch) =>
		patch.file.test ? [] : compare(patch, before.get(patch.file.path) ?? [], after.get(patch.file.path) ?? []),
	);
	findMoves(symbols, before, after);

	const names = new Set(symbols.map((s) => s.name));
	const sides: [Side, Side] = [{ outlines: new Map() }, { outlines: new Map() }];
	for (const { file } of code) {
		if (file.test) continue;
		const old = oldText.get(file.oldPath ?? file.path);
		const now = newText.get(file.path);
		if (old !== undefined) sides[0].outlines.set(file.path, (await outline(file.lang!, old, names))!);
		if (now !== undefined) sides[1].outlines.set(file.path, (await outline(file.lang!, now, names))!);
	}
	const was = resolve(
		sides[0],
		symbols.filter((s) => s.change !== "added"),
	);
	const is = resolve(
		sides[1],
		symbols.filter((s) => s.change !== "removed"),
	);
	const edges: Edge[] = [];
	// Whose name it is can be clear on one side alone: a call is new or gone only when its words are.
	const [said, says] = sides.map(mentions) as [Set<string>, Set<string>];
	const words = ({ from, to }: Omit<Edge, "change">) => `${from}>${to.split(/[#.]/).at(-1)}`;
	for (const [key, edge] of is)
		edges.push({ ...edge, change: was.has(key) || said.has(words(edge)) ? "same" : "added" });
	for (const [key, edge] of was)
		if (!is.has(key) && !says.has(words(edge))) edges.push({ ...edge, change: "removed" });
	return { files: patches.map((p) => p.file), symbols, edges };
}

function within(lines: number[], from: number, to: number): number {
	let n = 0;
	for (const line of lines) if (line >= from && line <= to) n++;
	return n;
}

function compare(patch: FilePatch, before: Decl[], after: Decl[]): Sym[] {
	const { path } = patch.file;
	const old = new Map(before.map((d) => [d.qual, d]));
	const out: Sym[] = [];
	const base = (d: Decl) => ({
		id: `${path}#${d.qual}`,
		name: d.name,
		kind: d.kind,
		path,
		line: d.line,
		endLine: d.endLine,
		exported: d.exported,
	});
	const seen = new Set<string>();
	for (const now of after) {
		if (seen.has(now.qual)) continue;
		seen.add(now.qual);
		const was = old.get(now.qual);
		const add = within(patch.added, now.line, now.endLine);
		if (!was) {
			out.push({ ...base(now), change: "added", sigNew: now.sig, add, del: 0 });
			continue;
		}
		const del = within(patch.deleted, was.line, was.endLine);
		if (add + del === 0) continue;
		out.push({ ...base(now), change: "modified", sigOld: was.sig, sigNew: now.sig, add, del });
	}
	for (const was of before) {
		if (seen.has(was.qual)) continue;
		seen.add(was.qual);
		out.push({
			...base(was),
			change: "removed",
			sigOld: was.sig,
			add: 0,
			del: within(patch.deleted, was.line, was.endLine),
		});
	}
	return out;
}

/** The same code gone from one file and new in another is one symbol that moved, and nothing to read. */
function findMoves(symbols: Sym[], before: Map<string, Decl[]>, after: Map<string, Decl[]>): void {
	const shapeOf = (side: Map<string, Decl[]>, s: Sym) =>
		side.get(s.path)?.find((d) => s.id === `${s.path}#${d.qual}`)?.shape;
	const gone = new Map<string, Sym>();
	for (const s of symbols) if (s.change === "removed" && s.del > 2) gone.set(`${s.name}:${shapeOf(before, s)}`, s);
	const moved = new Set<Sym>();
	for (const s of symbols) {
		if (s.change !== "added") continue;
		const from = gone.get(`${s.name}:${shapeOf(after, s)}`);
		if (!from || moved.has(from)) continue;
		s.movedFrom = from.id;
		s.change = "same";
		moved.add(from);
	}
	for (let i = symbols.length - 1; i >= 0; i--) if (moved.has(symbols[i]!)) symbols.splice(i, 1);
}

const holderOf = (path: string, decls: Decl[], line: number) => {
	const holder = decls.findLast((d) => line >= d.line && line <= d.endLine);
	return holder ? `${path}#${holder.qual}` : path;
};

/** Every name with who mentions it, whatever it stands for. */
function mentions(side: Side): Set<string> {
	const out = new Set<string>();
	for (const [path, { decls, refs }] of side.outlines)
		for (const ref of refs) out.add(`${holderOf(path, decls, ref.line)}>${ref.name}`);
	return out;
}

/** Who calls or uses whom, on one side of the change, by name: an import settles which, or the name is one of a kind. */
function resolve(side: Side, symbols: Sym[]): Map<string, Omit<Edge, "change">> {
	const byName = new Map<string, Sym[]>();
	const byPath = new Map<string, Sym[]>();
	for (const s of symbols) {
		(byName.get(s.name) ?? byName.set(s.name, []).get(s.name)!).push(s);
		(byPath.get(s.path) ?? byPath.set(s.path, []).get(s.path)!).push(s);
	}
	const out = new Map<string, Omit<Edge, "change">>();
	for (const [path, { decls, refs, imports }] of side.outlines) {
		for (const ref of refs) {
			const named = byName.get(ref.name)?.filter((s) => tongue(s.path) === tongue(path));
			if (!named?.length) continue;
			const from = holderOf(path, decls, ref.line);
			const target = pick(named, ref.name, ref.member, path, imports);
			if (!target || target.id === from || from.startsWith(`${target.id}.`)) continue;
			const key = `${from}>${target.id}`;
			if (ref.kind === "calls" || !out.has(key)) out.set(key, { from, to: target.id, kind: ref.kind });
		}
	}
	return out;
}

function pick(
	named: Sym[],
	name: string,
	member: boolean,
	path: string,
	imports: Map<string, string>,
): Sym | undefined {
	// Of `x.name()` only the name is known, so it has to be a telling one: `Delete` and `Validate` are anybody's.
	if (member) {
		const only = named.length === 1 && /[a-z0-9]_?[A-Z]|[a-z]_[a-z]/.test(name) ? named[0]! : undefined;
		// In Go `x` may be a package, and the name a function of it.
		return only && (only.kind === "method" || (path.endsWith(".go") && only.exported)) ? only : undefined;
	}
	const here = named.find((s) => s.path === path && s.kind !== "method");
	if (here) return here;
	const from = imports.get(name);
	const open = named.filter((s) => s.exported && s.kind !== "method");
	if (from?.startsWith(".")) {
		const target = join(path, from);
		return (
			open.find((s) => stem(s.path) === target || stem(s.path) === `${target}/index`) ??
			(open.length === 1 ? open[0] : undefined)
		);
	}
	if (from) {
		// A package's name ends as its folder does: `@acme/sdk` is in `packages/core/sdk`.
		const last = from.split("/").slice(from.startsWith("@") ? 1 : 0);
		return open.find((s) => last.every((bit) => s.path.includes(bit))) ?? (open.length === 1 ? open[0] : undefined);
	}
	if (!/\.(go|java|rs)$/.test(path)) return undefined;
	// A Go or Java file sees all of its own folder without an import.
	const beside = /\.rs$/.test(path) ? [] : named.filter((s) => s.kind !== "method" && folder(s.path) === folder(path));
	return beside[0] ?? (open.length === 1 ? open[0] : undefined);
}

const folder = (path: string) => path.split("/").slice(0, -1).join("/");
/** What code of one kind can call: a Go type is not the Python class of the same name. */
const tongue = (path: string) =>
	path
		.split(".")
		.at(-1)!
		.replace(/^[cm]?[jt]sx?$/, "ts");
export const stem = (path: string) => path.replace(/\.[a-z]+$/, "");
export function join(path: string, relative: string): string {
	const bits = path.split("/").slice(0, -1);
	for (const bit of relative.split("/")) {
		if (bit === "..") bits.pop();
		else if (bit !== ".") bits.push(bit);
	}
	return bits.join("/").replace(/\.[jt]sx?$/, "");
}

export type { FileChange };
