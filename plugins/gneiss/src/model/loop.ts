import type { Claim } from "./marks.ts";

/** A conversation feedback goes to, by the session it is in. */
export interface Recipient {
	session: string;
	conversation: string;
}
/** An edit no claim covers. */
export interface Unasked {
	path: string;
	line: number;
	endLine: number;
}

/** An agent's word that a change can be read, once or again. */
export interface Ready {
	/** The round it opens, from 1. */
	round: number;
	at: number;
	summary: string;
	/** The code it was said of: `base tree`. */
	code: string;
	claims: (Claim & { note: string })[];
	/** Sent back, and not a word of it. */
	missing: string[];
	unasked: Unasked[];
	/** Somebody looked at it. */
	seen?: true;
}

/** A review of a place, from the first look to approval. */
export interface Loop {
	/** Its place, by which agents name it as well. */
	id: string;
	/** How to open it: a folder on its machine, and what one would type there. */
	machine: string;
	folder: string;
	spec: string;
	/** Where its feedback goes: who asked for it, else the conversation it was opened from. */
	to: Recipient;
	/** An agent asked for it, which then made the change. */
	asked: boolean;
	title: string;
	/** How many rounds were finished. */
	round: number;
	/** `away`: with the agent. */
	state: "reading" | "away" | "approved";
	ready?: Ready;
	/** The round that was finished last, or is on its way. */
	last?: Round;
	/** How often the agent was asked to go on since. */
	nudged?: number;
	/** Others who called the same branch ready. */
	also?: { session: string; name: string; at: number; summary: string }[];
}

export interface Round {
	/** From 1. */
	round: number;
	/** Its name for who sends and who receives: sent twice, it is taken once. */
	key: string;
	verdict: "changes" | "approved";
	notes: string[];
	to: Recipient;
	/** The code it was about: `base tree`. */
	code: string;
	at: number;
	/** It is in the conversation. Until then nothing counts as sent. */
	arrived?: true;
}

/** Short enough to copy and long enough to tell apart: how an agent sees a note's name. */
export const short = (id: string) => id.replace(/-/g, "").slice(0, 8);
