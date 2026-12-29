import type { Film } from "../model/film.ts";
import type { Review } from "../model/types.ts";
import { QUOTED, quoted } from "./quoted.ts";
import { misshapen, type Schema } from "./shape.ts";

const text = (max: number, description: string) => ({ type: "string", maxLength: max, description });
const list = (items: Schema, min: number, max: number) => ({ type: "array", items, minItems: min, maxItems: max });
const object = (properties: Record<string, Schema>, optional: string[] = []) => ({
	type: "object",
	properties,
	required: Object.keys(properties).filter((k) => !optional.includes(k)),
	additionalProperties: false,
});
const told = {
	title: text(34, "2 to 5 words, such as Before or Now"),
	line: text(96, "what this scene is about, one sentence"),
	sources: list({ type: "string" }, 1, 4),
};
const say = text(84, "the point of the scene, said at its end");

export const FILM_SCHEMA = object({
	idea: text(90, "the one idea most of the change follows from, a sentence"),
	parts: list({ type: "string" }, 1, 8),
	scenes: list(
		{
			anyOf: [
				object({
					kind: { const: "search" },
					...told,
					start: text(26, "what sets out, such as a call"),
					columns: list(text(18, "a heading"), 1, 3),
					rows: list(
						object({
							name: text(26, "a place"),
							cells: list(text(22, "what is there; empty for nothing"), 1, 3),
						}),
						1,
						4,
					),
					hops: list(
						object(
							{ row: { type: "integer" }, col: { type: "integer" }, say: text(70, "said as it gets there") },
							["say"],
						),
						2,
						7,
					),
					say,
				}),
				object({
					kind: { const: "words" },
					...told,
					words: list(
						object(
							{
								text: text(16, "a piece, with its dot or slash"),
								means: text(16, "what it stands for"),
								key: { type: "boolean" },
							},
							["means", "key"],
						),
						2,
						6,
					),
					stops: list(object({ name: text(24, "who"), does: text(36, "does what") }), 1, 4),
					say,
				}),
				object({
					kind: { const: "path" },
					...told,
					stops: list(
						object({
							name: text(28, "who"),
							does: text(48, "does what"),
							change: { type: "string", enum: ["added", "removed", "modified", "same"] },
						}),
						2,
						6,
					),
					say,
				}),
				object({
					kind: { const: "become" },
					...told,
					from: list(object({ name: text(24, "what was"), into: { type: "integer" } }), 1, 6),
					to: list(text(24, "what is now"), 1, 4),
					say,
				}),
			],
		},
		2,
		4,
	),
	look: list(object({ part: { type: "string" }, ask: text(90, "a question") }), 1, 3),
});

/** What whoever writes the script has to know. */
export function filmBrief({ atlas, source }: Review): string {
	return `Write the script of a short explainer of this change: under a minute, for an engineer who has not seen it. A player draws it. It opens by itself with the files and the map, plays your scenes, and ends on where to look first.

${source.head ? `Commits ${source.base}..${source.head}: read old code with \`git show ${source.base}:path\`, new with \`git show ${source.head}:path\`.` : `Uncommitted work: read old code with \`git show ${source.base}:path\`, new from the files.`}

${QUOTED}
${quoted(`The change: ${atlas.title}. ${atlas.thesis}

Parts (id: name, what changed)
${atlas.parts.map((p) => `${p.id}: ${p.name}. ${p.summary}${p.watch ? ` Question: ${p.watch}` : ""}`).join("\n")}

Flows
${atlas.flows.map((f) => `${f.name} (${f.trigger}): ${f.steps.map((s) => `[${s.change}] ${s.symbol?.split("#")[1] ?? s.part}: ${s.text}`).join(" / ")}`).join("\n")}`)}

How to go about it
1. Find the one idea most of the change follows from. Not a summary of everything.
2. Read the code that shows it, old and new. Every scene must be true: check each name, order and number in the code before you use it. Take example values from the code or its tests.
3. Write 2 to 4 scenes that make the idea visible. Usually how it was, then how it is now, with the same example in both, so that the difference is what you see. Then, if it matters to people, what happens to what they have.

Scene kinds
- search: something is looked for, place by place, over a small grid. Rows are places, columns kinds of thing; hops are the cells visited in order (from 0). An empty cell is a miss.
- words: a name or call taken apart into pieces (key: true for those that matter), then the stops it leads to.
- path: what happens, in order. A removed stop is shown and passed by.
- become: things that turn into others; into is the index in \`to\`.

Rules
- Say what you simplified only if it would mislead otherwise. Leave out what you could not check.
- sources: changed files (\`path\`) or symbols (\`path#name\`) that show the scene is true.
- parts and look use part ids. look: the three parts worth reading first, most important first.
- Plain words, short sentences. No praise, no filler, no em dashes. Keep to the lengths: the picture has no room for more.

The script is JSON of this shape:
${JSON.stringify(FILM_SCHEMA)}`;
}

/** What is wrong with a script, in words its author can act on. Nothing: it can play. */
export function checkFilm(film: Film, { atlas, facts }: Review): string[] {
	const wrong = misshapen(film, FILM_SCHEMA);
	if (wrong.length) return wrong;

	const parts = new Set(atlas.parts.map((p) => p.id));
	for (const id of [...film.parts, ...film.look.map((l) => l.part)])
		if (!parts.has(id)) wrong.push(`no part "${id}" on the map`);
	const known = new Set([...facts.files.map((f) => f.path), ...facts.symbols.map((s) => s.id)]);
	film.scenes.forEach((scene, i) => {
		const at = `scenes[${i}]`;
		for (const source of scene.sources)
			if (!known.has(source)) wrong.push(`${at}.sources: "${source}" is no changed file or symbol`);
		if (scene.kind === "search") {
			for (const row of scene.rows)
				if (row.cells.length !== scene.columns.length)
					wrong.push(`${at}: row "${row.name}" needs ${scene.columns.length} cells`);
			for (const { row, col } of scene.hops)
				if (scene.rows[row]?.cells[col] === undefined) wrong.push(`${at}: no cell at row ${row}, column ${col}`);
		}
		if (scene.kind === "become")
			for (const { name, into } of scene.from)
				if (scene.to[into] === undefined) wrong.push(`${at}: "${name}" goes into ${into}, which is not there`);
	});
	return wrong;
}
