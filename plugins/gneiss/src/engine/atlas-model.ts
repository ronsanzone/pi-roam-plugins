import { rangeOf, slicePatch } from "../model/slice.ts";
import type { Atlas, Change, Facts, Flow, Link, Part, ReviewSource, Sym } from "../model/types.ts";
import { fillShown, linksBetween, together } from "./atlas-code.ts";
import type { FilePatch } from "./patch.ts";
import type { Schema } from "./shape.ts";

const str = (description: string) => ({ type: "string", description });
const list = (properties: Record<string, Schema>, optional: string[] = []) => ({
	type: "array",
	items: {
		type: "object",
		properties,
		required: Object.keys(properties).filter((k) => !optional.includes(k)),
		additionalProperties: false,
	},
});
const CHANGE = { type: "string", enum: ["added", "removed", "modified", "same"] };

export const ATLAS_SCHEMA = {
	type: "object",
	properties: {
		explain: str(
			"Before you draw: how you would explain this system and this change to a colleague at a whiteboard, step by step, one short sentence per step, at most 8. The layers come out of this",
		),
		title: str("What the change does, at most 9 words"),
		thesis: str("Two or three short sentences: what was, what is now, why"),
		layers: list({
			id: str("short id"),
			name: str("1 to 4 words"),
			about: str("what you say as you point at it, a sentence of at most 14 words"),
		}),
		parts: list(
			{
				id: str("short id"),
				name: str("1 to 4 words, as an engineer on this project would call it"),
				layer: str("a layer's id, or aside"),
				role: str("what it does in the system, at most 14 words"),
				summary: str("what this change does to it, one or two full sentences"),
				files: { type: "array", items: { type: "string" }, description: "paths, or folder prefixes ending in /" },
				show: {
					type: "array",
					items: { type: "string" },
					description:
						"up to 3 changed functions or types that say most about this part, bare names exactly as listed; empty for aside",
				},
				watch: str("the one thing here a reviewer must check, as a question; leave out when nothing stands out"),
			},
			["watch"],
		),
		links: list({
			from: str("part id: the one that calls or depends"),
			to: str("part id"),
			label: str("what passes between them, at most 5 words"),
			change: { type: "string", enum: ["added", "removed", "same"] },
		}),
		flows: list({
			id: str("short id"),
			name: str("2 to 5 words"),
			trigger: str("what sets it off, at most 10 words"),
			steps: list(
				{
					part: str("part id"),
					symbol: str("the function or type this step is, its bare name exactly as listed"),
					text: str("what happens here, at most 18 words"),
					change: CHANGE,
				},
				["symbol"],
			),
		}),
	},
	required: ["explain", "title", "thesis", "layers", "parts", "links", "flows"],
	additionalProperties: false,
};

export const ATLAS_SYSTEM = `You draw the map a senior engineer builds in their head while reviewing a large change, so that the reviewer has it before reading any code. You are given facts read from git and from the parsed source. You add what the facts can't say: names, grouping, order and meaning.

Rules
- Understand first. Work out how the system runs, who starts what, and what this change does to it. Write that down in explain, as the steps you would take a colleague through. Then draw those steps.
- Layers are those steps, first to last: what you would draw first on the whiteboard, and what next, so that each rests on the one before. A layer is one job in how this system works, named for what it does here ("What you ask for", "Decides what should run", "Builds the pods", "Carries the queries"). It is not a folder, a technology or a kind of code: never "Core", "Foundations", "Utilities", "Types", "Data and support", "Backend". Someone who reads only the layers' names and sentences, top to bottom, knows how the thing works.
- As many layers as the explanation has: two for a small change, seldom more than six. A shared type or helper goes in the step it serves most. Start where something sets the system off, so that links mostly run down.
- Parts: a part is a piece with one job, not a folder: join folders with one job, split a folder with several. As many as the change has pieces a reviewer must tell apart: two or three for a small change, seldom more than sixteen, at most five in a layer.
- What only follows (tests, renames, generated files, lockfiles, manifests, docs) goes in one to three parts whose layer is "aside", shown below the explanation.
- Place every changed file: give a folder prefix ending in "/" where a whole folder belongs together, and exact paths for exceptions. The longest match wins.
- Links: what calls or depends on what, from the listed calls. Only those that explain the change, about as many as there are parts. Leave out what nearly everything uses.
- Flows: the real paths through the running system that this change alters, at most 4, none if nothing runs differently. 3 to 8 steps each, in the order things happen, each step in a part, naming the function when it is listed. Mark a step added, modified or removed only if this change does that to it. Include a removed step where the old path had one worth knowing about.
- Everything you say must follow from what you were given. Don't guess at motives.

How to write
Your reader is a good engineer who has never opened this project. They read the title and the thesis first, then one card at a time.
- title says what the change does for the people who use the system, in plain words, no code names.
- thesis: what the system is in half a sentence, what it could not do or did badly, what it does now. Two or three connected sentences.
- role says what the part is, so that its name makes sense: "Proxy that spreads queries over the search servers", not "L7 LB config rendering".
- summary is one or two full sentences: who does what now, and why, if you were shown why. It must make sense without the code beside it. Name at most one function.
- watch is a question a reviewer has to judge, with what would go wrong if the answer is no.
- Introduce a project's word before you use it, or use an ordinary one. No slogans, no "X, not Y", no clipped notes, no praise or filler ("robust", "seamless", "leverages", "ensures"), no em dashes. Name code as the code does.`;

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}\n[cut]`);
const MARK: Record<Change, string> = { added: "+", removed: "-", modified: "~", same: "=" };

/** The change as text for a model: all of its outline, and as much of the code as is worth its place. */
export function digest(source: ReviewSource, facts: Facts, patches: FilePatch[], budget = 300_000): string {
	const out: string[] = [];
	out.push(`# Change: ${source.label}\n${cut(source.description, 6000)}`);

	const uses = new Map<string, number>();
	for (const e of facts.edges)
		if (e.from.split("#")[0] !== e.to.split("#")[0]) uses.set(e.to, (uses.get(e.to) ?? 0) + 1);
	const worth = (s: Sym) =>
		(s.add + s.del) * (s.sigOld !== s.sigNew ? 1.5 : 1) + (uses.get(s.id) ?? 0) * 12 + (s.exported ? 10 : 0);

	const byDir = new Map<string, FilePatch[]>();
	for (const p of patches) {
		const dir = p.file.path.split("/").slice(0, -1).join("/") || ".";
		(byDir.get(dir) ?? byDir.set(dir, []).get(dir)!).push(p);
	}
	const symbolsOf = Map.groupBy(facts.symbols, (s) => s.path);
	out.push("# Files (+ new, - deleted, ~ changed; then lines added/removed; then its main symbols)");
	for (const [dir, files] of [...byDir].sort(([a], [b]) => a.localeCompare(b))) {
		const dull = files.every((p) => p.file.noise || p.file.test);
		if (dull && files.length > 4) {
			out.push(`${dir}/ ${files.length} files of ${files[0]!.file.noise ?? "tests"}`);
			continue;
		}
		out.push(`${dir}/`);
		for (const { file } of files) {
			const symbols = (symbolsOf.get(file.path) ?? []).sort((a, b) => worth(b) - worth(a)).slice(0, 9);
			out.push(
				`  ${MARK[file.change]}${file.path.slice(dir === "." ? 0 : dir.length + 1)} ${file.add}/${file.del}${file.oldPath ? ` from ${file.oldPath}` : ""}${file.noise ? ` ${file.noise}` : ""}${symbols.length ? `: ${symbols.map((s) => `${MARK[s.change]}${s.name}`).join(" ")}` : ""}`,
			);
		}
	}

	const calls = new Map<string, { n: number; eg: Set<string>; add: number; del: number }>();
	const dirOf = (id: string) => id.split("#")[0]!.split("/").slice(0, -1).join("/");
	for (const e of facts.edges) {
		const [from, to] = [dirOf(e.from), dirOf(e.to)];
		if (from === to) continue;
		const at = calls.get(`${from} > ${to}`) ?? { n: 0, eg: new Set(), add: 0, del: 0 };
		at.n++;
		if (e.change === "added") at.add++;
		if (e.change === "removed") at.del++;
		if (at.eg.size < 4) at.eg.add(e.to.split("#")[1]!);
		calls.set(`${from} > ${to}`, at);
	}
	out.push("# Calls and uses between folders (total, new, gone, examples)");
	for (const [key, { n, add, del, eg }] of [...calls].sort((a, b) => b[1].n - a[1].n).slice(0, 90))
		out.push(`${key}: ${n} +${add} -${del} (${[...eg].join(", ")})`);

	out.push("# Contracts that changed, most used first");
	const contracts = facts.symbols
		.filter((s) => s.exported && s.sigOld !== s.sigNew && !s.movedFrom)
		.sort((a, b) => worth(b) - worth(a));
	for (const s of contracts.slice(0, 60)) {
		out.push(`## ${s.id} (${s.change}, used ${uses.get(s.id) ?? 0}x)`);
		if (s.sigOld && s.change === "modified") out.push(`before:\n${cut(s.sigOld, 700)}`);
		if (s.change !== "removed") out.push(`${s.change === "modified" ? "now:\n" : ""}${cut(s.sigNew ?? "", 900)}`);
	}

	out.push("# Diffs of the files that matter most (cut)");
	const heat = new Map<string, number>();
	for (const s of facts.symbols) heat.set(s.path, (heat.get(s.path) ?? 0) + worth(s));
	let left = budget - out.reduce((n, s) => n + s.length, 0);
	const hot = patches
		.filter((p) => !p.file.noise && !p.file.test)
		.sort((a, b) => (heat.get(b.file.path) ?? 0) - (heat.get(a.file.path) ?? 0));
	for (const [i, p] of hot.entries()) {
		if (left < 500) break;
		const room = Math.min(i < 8 ? 18_000 : 9000, left);
		const text = p.text.length <= room ? p.text : heart(p, symbolsOf.get(p.file.path) ?? [], worth, room);
		out.push(text);
		left -= text.length;
	}
	return out.join("\n");
}

/** Of a diff too long to show whole, the functions that matter most, whole. */
function heart(p: FilePatch, symbols: Sym[], worth: (s: Sym) => number, room: number): string {
	const picked: Sym[] = [];
	let size = p.text.indexOf("\n@@") + 200;
	for (const s of symbols.filter((s) => s.add + s.del > 0).sort((a, b) => worth(b) - worth(a))) {
		if (picked.some((t) => s.line <= t.endLine && t.line <= s.endLine)) continue;
		const long = slicePatch(p.text, [rangeOf(p.text, s)]).length;
		if (size + long > room) continue;
		picked.push(s);
		size += long;
	}
	return picked.length
		? `${slicePatch(
				p.text,
				picked.map((s) => rangeOf(p.text, s)),
			)}[the rest of this file is left out]`
		: cut(p.text, room);
}

/** A map as a model writes it. */
export type Drawn = Omit<Atlas, "by" | "links" | "parts"> & {
	parts: (Omit<Part, "change" | "show"> & { show?: string[] })[];
	links: Omit<Link, "evidence" | "names">[];
};

/** Where what only follows from the change stands, below the explanation. */
const ASIDE = { id: "aside", name: "Also changed", about: "Follows from the rest." };

/** Holds what a model wrote to the facts: every file in one part, no part that isn't there, links the code shows counted. */
export function checkAtlas(drawn: Drawn, facts: Facts): Atlas {
	const layers = [...drawn.layers.filter((l) => l.id !== ASIDE.id), ASIDE];
	const known = new Set(layers.map((l) => l.id));
	const parts: Part[] = drawn.parts.map((p) => ({
		...p,
		layer: known.has(p.layer) ? p.layer : layers.at(-1)!.id,
		change: "modified",
		files: [],
		show: [],
	}));

	const rules = drawn.parts
		.flatMap((p, i) => p.files.map((rule) => ({ rule: rule.replace(/^\.\//, ""), i })))
		.sort((a, b) => b.rule.length - a.rule.length);
	const loose: string[] = [];
	for (const file of facts.files) {
		const hit = rules.find(
			({ rule }) =>
				file.path === rule ||
				(rule.endsWith("/") && file.path.startsWith(rule)) ||
				file.path.startsWith(`${rule}/`),
		);
		if (hit) parts[hit.i]!.files.push(file.path);
		else loose.push(file.path);
	}
	if (loose.length) {
		parts.push({
			id: "unplaced",
			name: "Not placed",
			layer: layers.at(-1)!.id,
			role: "Files the map's author left out.",
			summary: `${loose.length} changed files that no part claimed.`,
			change: "modified",
			files: loose,
			show: [],
		});
	}
	const byPath = new Map(facts.files.map((f) => [f.path, f]));
	const kept = parts.filter((p) => p.files.length > 0);
	// New, gone or changed is a fact, not an opinion.
	for (const part of kept) part.change = together(part.files.map((f) => byPath.get(f)!));
	const ids = new Set(kept.map((p) => p.id));
	const bare = (name: string) => name.replace(/\(.*$/, "").split(/[#.]/).at(-1);
	for (const part of kept) {
		if (part.layer === ASIDE.id) continue;
		const files = new Set(part.files);
		for (const name of drawn.parts.find((p) => p.id === part.id)?.show ?? []) {
			const real = facts.symbols.find((s) => files.has(s.path) && s.name === bare(name));
			if (real && !part.show.includes(real.id)) part.show.push(real.id);
		}
	}
	fillShown(
		facts,
		kept.filter((p) => p.layer !== ASIDE.id),
	);

	const found = new Map(linksBetween(facts, kept).map((l) => [`${l.from}>${l.to}`, l]));
	const links = drawn.links
		.filter((l) => ids.has(l.from) && ids.has(l.to) && l.from !== l.to)
		.map((l) => {
			const real = found.get(`${l.from}>${l.to}`);
			return { ...l, change: real?.change ?? l.change, evidence: real?.evidence ?? 0, names: real?.names ?? [] };
		});

	const partOf = new Map(kept.flatMap((p) => p.files.map((f) => [f, p.id] as const)));
	const flows: Flow[] = drawn.flows
		.map((flow) => ({
			...flow,
			steps: flow.steps
				.filter((s) => ids.has(s.part))
				.map(({ symbol, ...step }) => {
					const named = symbol ? facts.symbols.filter((s) => s.name === bare(symbol)) : [];
					const real =
						named.find((s) => partOf.get(s.path) === step.part) ?? (named.length === 1 ? named[0] : undefined);
					return { ...step, ...(real ? { symbol: real.id } : {}) };
				}),
		}))
		.filter((f) => f.steps.length > 1);
	return {
		...drawn,
		layers: layers.filter((l) => kept.some((p) => p.layer === l.id)),
		parts: kept,
		links,
		flows,
		by: "model",
	};
}
