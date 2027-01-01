import type { Change } from "./types.ts";

/**
 * The explainer of a change, as a script: what is said and what is on the picture. The player opens it with the files
 * and the map, plays the scenes, and ends on where to look first.
 */
export interface Film {
	/** The one idea most of the change follows from, as a sentence. */
	idea: string;
	/** Ids of the parts the idea runs through. */
	parts: string[];
	scenes: Scene[];
	/** Three parts to read first, each with the question to have in mind. */
	look: { part: string; ask: string }[];
	/** The code it is about changed since. */
	older?: true;
}

interface Told {
	title: string;
	/** Under the title: what this scene is about. */
	line: string;
	/** Changed files or symbols (`path` or `path#name`) that show it is so. */
	sources: string[];
}

export type Scene = Told &
	(
		| {
				/** Something is looked for, place by place. */
				kind: "search";
				/** What sets out. */
				start: string;
				columns: string[];
				/** A cell with no text holds nothing. */
				rows: { name: string; cells: string[] }[];
				hops: { row: number; col: number; say?: string }[];
				say: string;
		  }
		| {
				/** A name or call taken apart, then what it leads to. */
				kind: "words";
				words: { text: string; means?: string; key?: boolean }[];
				stops: { name: string; does: string }[];
				say: string;
		  }
		| {
				/** What happens, in order. A step that is gone is passed by. */
				kind: "path";
				stops: { name: string; does: string; change: Change }[];
				say: string;
		  }
		| {
				/** Things that turn into others: tables, types, settings. */
				kind: "become";
				from: { name: string; into: number }[];
				to: string[];
				say: string;
		  }
	);
