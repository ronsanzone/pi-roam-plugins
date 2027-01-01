import type { WorkerInitializationRenderOptions } from "@pierre/diffs/react";
import { type ComponentType, createContext, useContext } from "react";
import type { Followed } from "../engine/follow.ts";
import type { Film } from "../model/film.ts";
import type { Findings, Offer, Pass, Uses, Wants } from "../model/findings.ts";
import type { Loop } from "../model/loop.ts";
import type { MarkOp, Note } from "../model/marks.ts";
import type { Since, Step } from "../model/seen.ts";
import type { StandingTour } from "../model/tour.ts";
import type { Review } from "../model/types.ts";
import type { Care } from "../model/way.ts";

export interface Drawing {
	/** The review it is of. */
	id: string;
	state: "drawing" | "done" | "failed";
	/** The map as the model has written it so far, unchecked. */
	drawn?: unknown;
	why?: string;
}

export type Way = Pick<Step, "path" | "from" | "to">;
/** What is left on a review, by people and agents. */
export interface Left {
	notes: Note[];
	/** What readers of their own found, and how far they are. */
	reading: Findings;
	loop?: Loop;
	/** Where a round goes. */
	to: {
		name: string;
		/** Why it can't go there. */
		gone?: string;
		/** The conversation this page is in, when that is another. */
		here?: string;
		/** It is of this session, so the page knows whether it works. */
		ours: boolean;
	};
}
export interface Opened extends Left {
	review: Review;
	/** Where notes on lines are by now, for those whose code went on. */
	followed: Record<string, Followed>;
	steps: Step[];
	/** What of it is new since it was read, for files read once and not as they are now. */
	since: Record<string, Since>;
	drawn: boolean;
	film: Film | null;
	tour: StandingTour | null;
	/** Files whose changed lines do something that wants care, and what. */
	care: Care[];
}

/** Who is to read, and what. */
export interface Asked {
	kind: Pass["kind"];
	first?: { provider: string; model: string };
	second?: { provider: string; model: string };
	/** One model is to do. */
	one?: boolean;
	wants: Wants;
}

/** What the page needs from where it runs: the standalone server, or Pi. It knows nothing else of either. */
export interface Host {
	/** Of this page and no other: what it held is found again when the host takes it down and puts it up elsewhere. */
	id: string;
	/** What to review: a commit, `a..b`, a pull request's address, or nothing for the work in the folder. */
	spec: string;
	review(): Promise<Opened>;
	/** To another change. */
	goTo(spec: string): void;
	patches(id: string, paths: string[]): Promise<string[]>;
	/** `from`: a content that was read, in place of the old one. */
	files(id: string, path: string, from?: string): Promise<{ old: string; new: string }>;
	/** Steps a person read, and files that are unread again in this review. */
	read(review: Review, add: Way[], clear: string[]): Promise<unknown>;
	mark(place: string, op: MarkOp): Promise<unknown>;
	draw(id: string): Promise<unknown>;
	/** A change without a map or a tour gets them as it opens, unasked. */
	drawsAlone: boolean;
	/** The drawing under way, told at once and at each step. */
	watchDrawing(id: string, on: (drawing: Drawing) => void): () => void;
	/** Sends what is written in a note by itself, as a question. */
	ask(id: string, place: string, note: string): Promise<unknown>;
	/** Keeps what a note is written on, so that it can be found when the code went on. */
	holdContent(id: string, content: string): void;
	finish(round: {
		review: Review;
		key: string;
		expect: number;
		verdict: "changes" | "approved";
		word: string;
		notes: string[];
		newer: boolean;
		foreign: boolean;
		here: boolean;
	}): Promise<unknown>;
	/** What having the change read by fresh eyes would take. No model is asked. */
	offer(id: string, asked: Asked): Promise<Offer>;
	/** Who uses what changed, on lines that did not. No model either. */
	uses(id: string): Promise<Uses>;
	readBy(id: string, asked: Asked, pass: string): Promise<unknown>;
	stopReading(place: string, pass: Pass): Promise<unknown>;
	decide(place: string, finding: string, does: "keep" | "drop" | "done" | "undo", note?: Note): Promise<unknown>;
	again(place: string, key: string, back: boolean): Promise<unknown>;
	nudge(place: string, times: number): Promise<unknown>;
	looked(place: string, ready: number): void;
	/** Whether anything in this session is at work: its agent, or one it gave the work to. */
	watchWork(on: (busy: boolean) => void): () => void;
	/** Has the explainer written. It comes through `watchFilm`. */
	askFilm(id: string, place: string): Promise<unknown>;
	watchFilm(id: string, place: string, on: (film: Film) => void): () => void;
	/** Has the tour written. It comes through `watchTour`. */
	askTour(id: string, place: string): Promise<unknown>;
	watchTour(id: string, place: string, on: (tour: StandingTour) => void): () => void;
	left(place: string): Promise<Left>;
	/** Something was left by another than this page: an answer, a claim, a round that arrived. */
	watchLeft(place: string, on: () => void): () => void;
	/** Told when the code of `review` is no longer what it was; again at the next look when `on` fails. */
	watchCode(review: Review, on: () => Promise<void>): () => void;
	/** A button with no more than a picture, as the host has them. */
	Tool: ComponentType<{ icon: "expand" | "shrink"; label: string; press(): void }>;
	/** Who answers. */
	who: string;
	worker(): Worker;
	colors: WorkerInitializationRenderOptions;
	dark: boolean;
	/** A part to open, `part` or a symbol's id; a new object goes there again. */
	place?: { at: string };
	onPlace(at: string | undefined): void;
}

export const HostContext = createContext<Host | null>(null);
export const useHost = () => useContext(HostContext)!;
