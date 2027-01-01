/** A change explained in writing, for someone who has never seen the project, with the code that decides each thing. */
export interface Tour {
	title: string;
	/** Markdown: the system before the change, what its pieces are, what was wrong or missing. */
	background: string;
	/** Markdown: what is different now, from outside, by an example the chapters go on with. */
	change: string;
	/** The project's own words the text goes on using. */
	terms: { term: string; means: string }[];
	chapters: Chapter[];
	/** What needs no close reading, and why. */
	skim: { what: string; why: string }[];
}

/** A tour with what became of the code it was written about. */
export interface StandingTour extends Tour {
	/** Chapters, from 0, whose code changed since. */
	moved: number[];
	/** Places whose code is not there any more, as `chapter place`, both from 0. */
	gone: string[];
}

export interface Chapter {
	title: string;
	/** Markdown. */
	text: string;
	code: Place[];
	/** What the reviewer has to judge, because the code does not settle it. */
	concern?: { ask: string; why: string };
}

export interface Place {
	/** A changed file. */
	file: string;
	/** A function or type in it, by its bare name. */
	symbol?: string;
	/** One line to find in it, as the code has it. */
	line?: string;
	/** What this is, and what to look for. */
	lead: string;
}

/** `Outer.name(…)` as people write it: `name`. */
export const bare = (name: string) => name.replace(/\(.*$/, "").split(/[#.]/).at(-1)!;
