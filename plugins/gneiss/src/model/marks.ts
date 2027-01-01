/** What a note is about. */
export type Anchor =
	| { kind: "part"; part: string }
	| { kind: "link"; part: string; to: string }
	| { kind: "step"; part: string; flow: string; step: number }
	| { kind: "symbol"; part: string; symbol: string }
	| { kind: "lines"; part: string; path: string; side: "old" | "new"; line: number; endLine: number; quote: string };

export interface Message {
	by: "me" | "model";
	text: string;
	/** Said to a model, which has not answered while nothing of its own follows. */
	asked?: "ask" | "edit";
}

export interface Note {
	id: string;
	anchor: Anchor;
	messages: Message[];
}

/** Notes and read marks as version 0.1 kept them, all of a place in one piece. */
export interface Kept {
	/** Files read, as `path@hash of its patch`. */
	read: string[];
	notes: Note[];
}

export type MarkOp =
	/** Adds to a note; the first message brings the note. An answer to a note that is gone is dropped. */
	{ do: "say"; note: string; anchor?: Anchor; message: Message } | { do: "drop"; note: string };

/** The page applies each to what it shows, and the store to the note it is about. */
export function applyMark(notes: Note[], op: MarkOp): Note[] {
	if (op.do === "drop") return notes.filter((n) => n.id !== op.note);
	const { note: id, anchor, message } = op;
	if (notes.some((n) => n.id === id))
		return notes.map((n) => (n.id === id ? { ...n, messages: [...n.messages, message] } : n));
	return anchor ? [...notes, { id, anchor, messages: [message] }] : notes;
}

/** What of a `Kept` was taken over: each note with how many messages it had, and the read marks. */
export interface Taken {
	notes: Record<string, number>;
	read: string[];
}
/** What is in `kept` that was not taken over yet. The earlier version may have run again in between. */
export function left(kept: Kept, taken: Taken | undefined): { notes: Note[]; more: Note[]; read: string[] } {
	const read = new Set(taken?.read);
	return {
		notes: kept.notes.filter((n) => taken?.notes[n.id] === undefined),
		more: kept.notes.flatMap((n) => {
			const had = taken?.notes[n.id];
			return had !== undefined && n.messages.length > had ? [{ ...n, messages: n.messages.slice(had) }] : [];
		}),
		read: kept.read.filter((k) => !read.has(k)),
	};
}
export const takenOf = (kept: Kept): Taken => ({
	notes: Object.fromEntries(kept.notes.map((n) => [n.id, n.messages.length])),
	read: kept.read,
});
