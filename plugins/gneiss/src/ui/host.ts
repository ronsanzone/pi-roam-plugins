import type { WorkerInitializationRenderOptions } from "@pierre/diffs/react";
import { type ComponentType, createContext, useContext } from "react";
import type { Film } from "../model/film.ts";
import type { MarkOp, Note } from "../model/marks.ts";
import type { Since, Step } from "../model/seen.ts";
import type { StandingTour } from "../model/tour.ts";
import type { Review } from "../model/types.ts";

export interface Drawing {
	/** The review it is of. */
	id: string;
	state: "drawing" | "done" | "failed";
	/** The map as the model has written it so far, unchecked. */
	drawn?: unknown;
	why?: string;
}

export type Way = Pick<Step, "path" | "from" | "to">;
export interface Opened {
	review: Review;
	notes: Note[];
	steps: Step[];
	/** What of it is new since it was read, for files read once and not as they are now. */
	since: Record<string, Since>;
	drawn: boolean;
	film: Film | null;
	tour: StandingTour | null;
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
	/** Puts the last thing said to a model. The answer comes through `watchMarks`; `onText` is it being written, where that shows. */
	ask(id: string, place: string, note: Note, onText: (text: string) => void): Promise<unknown>;
	/** Has the explainer written. It comes through `watchFilm`. */
	askFilm(id: string, place: string): Promise<unknown>;
	watchFilm(id: string, place: string, on: (film: Film) => void): () => void;
	/** Has the tour written. It comes through `watchTour`. */
	askTour(id: string, place: string): Promise<unknown>;
	watchTour(id: string, place: string, on: (tour: StandingTour) => void): () => void;
	/** Notes changed by another than this page: an answer. */
	watchMarks(place: string, on: (notes: Note[]) => void): () => void;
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
