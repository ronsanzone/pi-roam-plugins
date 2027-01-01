/** What readers that did not write the code found in a change, and what became of it. */

export interface Model {
	provider: string;
	model: string;
	/** As people know it. */
	name: string;
}

/** Lines something rests on, with what stands around them, so that they can be read without the code open. */
export interface Place {
	path: string;
	side: "old" | "new";
	line: number;
	quote: string;
	/** The content they are of, as `FileChange.old` and `now` have it. */
	content?: string;
	/** From the line `from` on. */
	around?: { from: number; lines: string[] };
	/** It is a line of the change, not one beside it. */
	changed?: true;
}

export type Weight = "serious" | "ordinary" | "small";
export const WEIGHTS: Weight[] = ["serious", "ordinary", "small"];

/** What a reader says when it reports. */
export interface Report {
	title: string;
	how: string;
	fix: string;
	weight: Weight;
	places: Place[];
}

/** What the one who checks says of a report: it sees the claim and the code, and not who made it. */
export interface Check {
	verdict: "holds" | "overstated" | "wrong" | "not_this_change";
	why: string;
	place: string;
	/** An earlier finding that says the same. */
	same?: string;
	/** What was put right in it. */
	right?: Partial<Omit<Report, "places"> & Pick<Effect, "when" | "before" | "after" | "sure" | "rests">>;
}

/** What the reader of newer code says of a finding from before. */
export interface Again {
	/** The pass that says it. */
	pass: string;
	state: "fixed" | "still" | "partly";
	why: string;
	place: string;
}

/** What a reader said, whatever it is, and what became of it. */
export interface Claimed {
	id: string;
	/** The pass and the reader that found it, and when. */
	pass: string;
	by: string;
	at: number;
	places: Place[];
	check?: Check;
	again?: Again;
	/** A person's word. `kept`: as the note `note`. `done`: fixed, and they agree. */
	decided?: "kept" | "dropped" | "done";
	note?: string;
}
export interface Finding extends Claimed, Report {
	places: Place[];
}

/** Who notices: a person who uses it, one who runs it or sets it up, a program outside, another part of this one. */
export type Who = "customer" | "admin" | "outside" | "system";
/** `proven`: the lines alone say so. `likely`: it rests on something else. `unknown`: it may reach there, and nothing here tells. */
export type Sure = "proven" | "likely" | "unknown";
/** What a change does to somebody, when it works as written. */
export interface Effect extends Claimed {
	kind: "effect";
	title: string;
	who: Who;
	when: string;
	before: string;
	after: string;
	sure: Sure;
	/** What it rests on, or what would settle it. */
	rests: string;
	/** So many of `places`, from the first, cause it. The others are the way to who notices. */
	causes: number;
}
/** What one would fear a change does, and it does not. */
export interface Same extends Claimed {
	kind: "same";
	title: string;
}
export type Reached = Effect | Same;

export interface Reader {
	/** Its name in the pass: what it does and which files it has. */
	id: string;
	/** `reach` follows what the change does to whom, and `weigh` checks that. */
	role: "find" | "check" | "again" | "reach" | "weigh";
	model: Model;
	state: "waiting" | "reading" | "done" | "stopped" | "failed";
	/** How many times it asked and was answered. */
	step: number;
	/** What it has in front of it: how many files, and how many findings of others. */
	files: number;
	claims?: number;
	/** What it did last, in a word or two: a file it read. */
	doing?: string;
	cost: number;
	began?: number;
	ended?: number;
	why?: string;
}

/** One press of the button: who read what, how far they are, and what they did not read. */
export interface Pass {
	id: string;
	/** `first`: the change, or as much as fits. `rest`: what did not fit. `new`: what is new since another. `check`: what was left unchecked. */
	kind: "first" | "rest" | "new" | "check";
	at: number;
	session: string;
	/** The code it is about: `base tree`. */
	code: string;
	/** How much of the review it was: all of it, or one commit. Each is read by itself. */
	scope: string;
	first: Model;
	second?: Model;
	/** Why there is no second one, where one was wanted. */
	alone?: string;
	readers: Reader[];
	state: "reading" | "checking" | "done" | "stopped" | "failed";
	/** Somebody asked it to stop. */
	stopping?: true;
	/** When one of them last said anything. */
	touched: number;
	ended?: number;
	why?: string;
	/** What was asked for; of 0.4, which looked for faults alone, nothing. */
	wants?: Wants;
	/** Files that were put in front of one that looks for faults, and of one that follows effects. */
	read: string[];
	wide?: string[];
	left: Left;
	/** What the readers say they did not look at. */
	unseen: string[];
	/** The same of who followed effects. */
	unsearched?: string[];
}

/**
 * The files that one kind of reader had, and whether each of them got to its end. Where all of them failed, nobody had
 * any: none found there says nothing.
 */
export function shownTo(pass: Pass, wants: "faults" | "effects"): { files: string[]; through: boolean } {
	const roles = wants === "faults" ? ["find", "again"] : ["reach"];
	const mine = pass.readers.filter((r) => roles.includes(r.role));
	const lost = pass.state === "failed" || (mine.length > 0 && mine.every((r) => r.state === "failed"));
	return {
		files: lost ? [] : wants === "faults" ? pass.read : (pass.wide ?? []),
		through: mine.every((r) => r.state === "done"),
	};
}

export type Wants = "faults" | "effects" | "both";

/** What nobody put in front of a reader, and why. */
export interface Left {
	/** There was no room. */
	full: string[];
	lines: number;
	/** Named to the readers, not shown. */
	tests: string[];
	/** Written by tools, pictures. */
	generated: number;
	/** Git ignores them by now, or they hold keys: not even the tools show them. */
	shut: string[];
	/** Too long to show whole. */
	partly: string[];
}

/** What a pass would do, before anybody presses anything. */
export interface Plan {
	/** Per reader side by side, the files it gets. */
	slices: string[][];
	/** Characters of the change for each. */
	room: number[];
	lines: number;
	left: Left;
}

export interface Offer {
	plan: Plan;
	wants: Wants;
	models: Model[];
	first?: Model;
	second?: Model;
	/** Why no second one is chosen. */
	alone?: string;
	/** By the choice of models, `first` alone and with each second: dollars at list price, from and to. */
	dollars: [number, number];
	minutes: [number, number];
}

export interface Findings {
	passes: Pass[];
	findings: Finding[];
	reached: Reached[];
}

export const scopeOf = (scope: { kind: string; commit?: string }) => scope.commit ?? scope.kind;
export const LIVE = (pass: Pass | undefined) => pass?.state === "reading" || pass?.state === "checking";
/** Readers say something every few seconds. After this long without a word they are gone. */
export const QUIET = 3 * 60_000;

/** What it says once it was checked. */
export const said = <T extends Claimed>(f: T): T => ({ ...f, ...f.check?.right });

export type Standing = "unchecked" | "open" | "kept" | "dropped" | "refused" | "same" | "fixed" | "done";
/** Where a finding stands. `has`: the notes that are there, as one that was taken out leaves its finding open again. */
export function standingOf(f: Claimed, has: (note: string) => boolean): Standing {
	if (f.check?.same) return "same";
	if (f.decided === "dropped") return "dropped";
	if (f.decided === "done") return "done";
	if (f.again?.state === "fixed") return "fixed";
	if (f.decided === "kept" && f.note && has(f.note)) return "kept";
	if (!f.check) return "unchecked";
	if (f.check.verdict === "wrong" || f.check.verdict === "not_this_change") return "refused";
	return "open";
}

/** The note a kept one becomes. */
export const noteText = (f: Finding): string => {
	const { title, how, fix } = said(f);
	return `${title}\n\n${how}\n\nFix: ${fix}`;
};

const WHO: Record<Who, string> = {
	customer: "people who use it",
	admin: "who runs it or sets it up",
	outside: "programs outside",
	system: "other parts of it",
};
export const whoNotices = (who: Who) => WHO[who];
export const effectText = (e: Effect): string => {
	const { title, when, before, after, rests, sure } = said(e);
	const only = sure === "proven" ? [] : [`${sure === "likely" ? "It rests on" : "What would settle it"}: ${rests}`];
	return [title, `When: ${when}`, `Before: ${before}`, `Now: ${after}`, ...only].join("\n\n");
};

/** The surest first, and those that reach people before those that reach programs. */
const ORDER: Sure[] = ["proven", "likely", "unknown"];
export const bySure = (a: Effect, b: Effect) =>
	ORDER.indexOf(said(a).sure) - ORDER.indexOf(said(b).sure) || a.at - b.at;

/** The heaviest first, then in the order they came. */
export const byWeight = (a: Finding, b: Finding) =>
	WEIGHTS.indexOf(said(a).weight) - WEIGHTS.indexOf(said(b).weight) || a.at - b.at;

/** A place that uses what changed and did not change itself. */
export interface Use {
	path: string;
	line: number;
	text: string;
	/** The function or type it stands in. */
	in?: string;
	test?: true;
}
/** What changed, and who uses it on lines the change did not touch. */
export interface Touched {
	id: string;
	symbol: string;
	name: string;
	/** Of a list or a type: the one thing in it that changed. */
	entry?: string;
	/** `gone`, or its entry is; `contract`: it takes or gives something else; `inside`: it only works differently. */
	why: "gone" | "entry" | "contract" | "inside";
	path: string;
	line: number;
	side: "old" | "new";
	uses: Use[];
	count: number;
	tests: number;
}
export interface Uses {
	groups: Touched[];
	/** How many files were looked through. */
	files: number;
	/** Files a clone without files does not have yet. */
	lacking?: number;
}
