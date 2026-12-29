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

/** What a person left on a review. */
export interface Marks {
	/** Files read, as `path@hash`: one that changes afterwards is unread again. */
	read: string[];
	notes: Note[];
}

export type MarkOp =
	| { do: "read"; keys: string[]; on: boolean }
	/** Adds to a note; the first message brings the note. An answer to a note that is gone is dropped. */
	| { do: "say"; note: string; anchor?: Anchor; message: Message }
	| { do: "drop"; note: string };

/** The page applies each to what it shows, and the store to what it keeps. */
export function applyMark(marks: Marks, op: MarkOp): Marks {
	if (op.do === "read") {
		const read = new Set(marks.read);
		for (const key of op.keys) op.on ? read.add(key) : read.delete(key);
		return { ...marks, read: [...read] };
	}
	if (op.do === "drop") return { ...marks, notes: marks.notes.filter((n) => n.id !== op.note) };
	const { note: id, anchor, message } = op;
	if (marks.notes.some((n) => n.id === id))
		return {
			...marks,
			notes: marks.notes.map((n) => (n.id === id ? { ...n, messages: [...n.messages, message] } : n)),
		};
	return anchor ? { ...marks, notes: [...marks.notes, { id, anchor, messages: [message] }] } : marks;
}
