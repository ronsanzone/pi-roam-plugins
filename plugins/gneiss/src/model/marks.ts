/** What a note is about. */
export type Anchor =
	| { kind: "part"; part: string; files?: string[] }
	| { kind: "link"; part: string; to: string }
	| { kind: "step"; part: string; flow: string; step: number }
	| { kind: "symbol"; part: string; symbol: string }
	| {
			kind: "lines";
			part: string;
			path: string;
			side: "old" | "new";
			line: number;
			endLine: number;
			quote: string;
			/** The content these lines are of, as `FileChange.old` and `now` have it. */
			content?: string;
			/** Chosen in a rendered document: what one read there, and which of several alike in these lines, from 0. */
			words?: string;
			nth?: number;
	  };

/** What an agent says became of a note, and what git shows of it. */
export interface Claim {
	/** The round it is said for, from 1. */
	round: number;
	did: "fixed" | "answered" | "not_done";
	/** Where it says it did it, in the code as it was then. */
	at: Spot[];
	/**
	 * Of `fixed`: whether there is an edit where it points. `elsewhere`: there is, far from the note. `near`: not where it
	 * points, but at the note. `unknown`: what was sent back is gone, so nothing can be said.
	 */
	seen?: "there" | "elsewhere" | "near" | "none" | "unknown";
}
export interface Spot {
	path: string;
	line: number;
	endLine: number;
}

export interface Message {
	by: "me" | "model";
	text: string;
	/** Said to an agent by itself. Since 0.3 a question only; before, `edit` asked for a change at once. */
	asked?: "ask" | "edit";
	/** Written, and with the next round. */
	unsent?: true;
	/** It went with this round, from 1. */
	round?: number;
	claim?: Claim;
}

export interface Note {
	id: string;
	anchor: Anchor;
	messages: Message[];
	settled?: true;
	/** Under way to the agent, under this name; of a question only. Sent again, it is the same one. */
	going?: string;
}

/**
 * Where a note stands. `kept`: for oneself, as those saved before 0.3; nothing sends it. `draft`: goes with the next
 * round. `asked`, `sent`: with the agent. `back`: it said something.
 */
export type NoteState = "kept" | "draft" | "asked" | "sent" | "back" | "settled";
export function stateOf({ settled, messages }: Note): NoteState {
	const last = messages.at(-1);
	if (last?.unsent) return "draft";
	if (settled) return "settled";
	if (!last) return "kept";
	if (last.by === "model") return "back";
	return last.round !== undefined ? "sent" : last.asked ? "asked" : "kept";
}

/** Notes and read marks as version 0.1 kept them, all of a place in one piece. */
export interface Kept {
	/** Files read, as `path@hash of its patch`. */
	read: string[];
	notes: Note[];
}

export type MarkOp =
	/** Adds to a note; the first message brings the note. An answer to a note that is gone is dropped. */
	| { do: "say"; note: string; anchor?: Anchor; message: Message }
	/** What one writes for the next round, in place of what was written for it before. */
	| { do: "write"; note: string; anchor?: Anchor; text: string }
	| { do: "unwrite"; note: string }
	/** One kept for oneself goes with the next round after all. */
	| { do: "join"; note: string }
	| { do: "settle"; note: string; on: boolean }
	/** Where it is, found in the code of today. */
	| { do: "place"; note: string; anchor: Anchor }
	| { do: "drop"; note: string };

/** The page applies each to what it shows, and the store to the note it is about. */
export function applyMark(notes: Note[], op: MarkOp): Note[] {
	if (op.do === "drop") return notes.filter((n) => n.id !== op.note);
	const there = notes.find((n) => n.id === op.note);
	const change = (to: (n: Note) => Note) => notes.map((n) => (n.id === op.note ? to(n) : n));
	if (op.do === "say" || op.do === "write") {
		const message: Message = op.do === "say" ? op.message : { by: "me", text: op.text, unsent: true };
		if (!there) return op.anchor ? [...notes, { id: op.note, anchor: op.anchor, messages: [message] }] : notes;
		return change(({ settled: _, going: __, ...n }) => {
			const before = op.do === "write" && n.messages.at(-1)?.unsent ? n.messages.slice(0, -1) : n.messages;
			// What is written for the next round stays last, whoever says something meanwhile.
			const own = op.do === "say" ? before.at(-1) : undefined;
			return {
				...n,
				messages: own?.unsent ? [...before.slice(0, -1), message, own] : [...before, message],
				...(op.do === "say" && __ !== undefined ? { going: __ } : {}),
			};
		});
	}
	if (!there) return notes;
	switch (op.do) {
		case "unwrite": {
			if (!there.messages.at(-1)?.unsent) return notes;
			const messages = there.messages.slice(0, -1);
			return messages.length ? change((n) => ({ ...n, messages })) : notes.filter((n) => n.id !== op.note);
		}
		case "join":
			return stateOf(there) !== "kept"
				? notes
				: change((n) => ({
						...n,
						messages: n.messages.map((m, i, all) => (i === all.length - 1 ? { ...m, unsent: true } : m)),
					}));
		case "settle":
			return change(({ settled: _, ...n }) => (op.on ? { ...n, settled: true } : n));
		case "place":
			return change((n) => ({ ...n, anchor: op.anchor }));
	}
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
