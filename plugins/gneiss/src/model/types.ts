/** What the engine reads out of git and the source. Facts only: no model writes any of this. */

export type Change = "added" | "removed" | "modified" | "same";

export interface Hunk {
	oldStart: number;
	oldLines: number;
	newStart: number;
	newLines: number;
}

export interface FileChange {
	path: string;
	/** Where it was, when it moved. */
	oldPath?: string;
	change: Change;
	add: number;
	del: number;
	lang?: string;
	/** What to spend no attention on, and why the engine thinks so. */
	noise?: "lockfile" | "generated" | "snapshot" | "binary" | "moved";
	test: boolean;
	hunks: Hunk[];
	/** Of this file's patch: another one means the file changed again. */
	hash: string;
}

export interface Sym {
	/** `path#Outer.name` */
	id: string;
	name: string;
	kind: "function" | "class" | "method" | "interface" | "type" | "enum" | "const" | "module";
	path: string;
	/** In the new file; in the old one for a removed symbol. 1-based, both included. */
	line: number;
	endLine: number;
	change: Change;
	exported: boolean;
	/** The declaration without its body, before and after. Different means the contract changed. */
	sigOld?: string;
	sigNew?: string;
	/** The same code, before, somewhere else: the id it had. */
	movedFrom?: string;
	add: number;
	del: number;
}

export interface Edge {
	/** Symbol ids; a caller in a file that did not change is `path` alone. */
	from: string;
	to: string;
	kind: "calls" | "uses";
	change: "added" | "removed" | "same";
}

export interface Facts {
	files: FileChange[];
	symbols: Sym[];
	edges: Edge[];
}

/** What a model writes on top: names, grouping and order. Every id in it is checked against the facts. */

export interface Layer {
	id: string;
	name: string;
	/** What someone explaining the system says as they point at it. */
	about: string;
}

export interface Part {
	id: string;
	name: string;
	layer: string;
	/** What it does in the system. */
	role: string;
	/** What this change does to it. */
	summary: string;
	change: Change;
	files: string[];
	/** The few changed symbols, by id, that say most about it. */
	show: string[];
	/** The one thing to look at closely, if there is one. */
	watch?: string;
}

export interface Link {
	from: string;
	to: string;
	label: string;
	change: "added" | "removed" | "same";
	/** Edges in the code that show this link. None: the model says so, the code does not. */
	evidence: number;
	/** What of it is called or used anew, or no more. */
	names: string[];
}

export interface FlowStep {
	part: string;
	/** Symbol id, when the step is one function. */
	symbol?: string;
	/** What happens here. */
	text: string;
	change: Change;
}

export interface Flow {
	id: string;
	name: string;
	/** What sets it off. */
	trigger: string;
	steps: FlowStep[];
}

export interface Atlas {
	title: string;
	/** Two or three sentences: what the change is and why. */
	thesis: string;
	/** The steps in which someone who knows the system would explain it, first to last. */
	layers: Layer[];
	parts: Part[];
	links: Link[];
	flows: Flow[];
	by: "code" | "model";
}

export interface ReviewSource {
	/** `whole`: no change, all of the code as it is. */
	kind: "working" | "range" | "pr" | "whole";
	repo: string;
	base: string;
	/** A commit, or the working tree. */
	head: string | null;
	label: string;
	/** The branch checked out, for its work whether committed or not. */
	branch?: string;
	/** The commit message or the pull request's text. */
	description: string;
	url?: string;
}

export interface Review {
	id: string;
	/** What is under review, whatever its latest state: where notes and marks belong. */
	place: string;
	/** The map was drawn for an earlier state of this change. */
	older?: boolean;
	source: ReviewSource;
	facts: Facts;
	atlas: Atlas;
	/** Milliseconds each step of the engine took. */
	timings: Record<string, number>;
}
