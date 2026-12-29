import type { WorkerInitializationRenderOptions } from "@pierre/diffs/react";
import { createContext, useContext } from "react";
import type { Film } from "../model/film.ts";
import type { MarkOp, Marks, Note } from "../model/marks.ts";
import type { Tour } from "../model/tour.ts";
import type { Review } from "../model/types.ts";

export interface Drawing {
	/** The review it is of. */
	id: string;
	state: "drawing" | "done" | "failed";
	/** The map as the model has written it so far, unchecked. */
	drawn?: unknown;
	why?: string;
}

/** What the page needs from where it runs: the standalone server, or Pi. It knows nothing else of either. */
export interface Host {
	/** What to review: a commit, `a..b`, a pull request's address, or nothing for the work in the folder. */
	spec: string;
	review(): Promise<{ review: Review; marks: Marks; drawn: boolean; film: Film | null; tour: Tour | null }>;
	/** To another change. */
	goTo(spec: string): void;
	patches(id: string, paths: string[]): Promise<string[]>;
	files(id: string, path: string): Promise<{ old: string; new: string }>;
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
	watchTour(id: string, place: string, on: (tour: Tour) => void): () => void;
	/** Marks changed by another than this page: an answer. */
	watchMarks(place: string, on: (marks: Marks) => void): () => void;
	/** The code may have changed: an agent's turn ended. */
	watchCode(on: () => void): () => void;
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
