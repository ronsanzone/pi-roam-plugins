// What a way to reach the owner is made of. A provider sends, and may bring back what they answered; the outbox and the
// inbox do the rest: retries, quiet hours, the log, the session it all belongs to. A new one is a file like the three
// here, a name in the contract and a place in `rules.ts`' order.
import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { Ask, Notice } from "./contract.ts";
import type { Line, Pending } from "./lines-store.ts";

export type Root = Ctx<PiRoamPrincipal>;

export type Message = Pick<Notice, "id" | "session" | "title" | "text" | "urgency"> & { readonly ask: Ask };

/** `sent`; `again`: it may go later; `refused`: it won't; `nowhere`: the owner has nothing on to take it. */
export type Outcome = "sent" | "again" | "refused" | "nowhere";

export type Sent = {
	readonly outcome: Outcome;
	/** A question the owner can answer there: `receive` looks for its answer. */
	readonly pending?: Pending;
	/** What is wrong, for the person to read. */
	readonly problem?: string;
};

/** Something the owner said, for a session. `id` names it for good: a session takes one id once. */
export type Incoming = { readonly id: string; readonly session: Notice["session"]; readonly text: string };

export type Got = {
	readonly messages: readonly Incoming[];
	/** Questions that are over, answered or not. */
	readonly settled?: readonly string[];
	/** How far it has read, for the next time. */
	readonly cursor?: number;
};

export interface Provider {
	/** `line`: how a person set it up; none for what needs no setting up. */
	send(message: Message, line: Line | undefined, root: Root): Promise<Sent>;
	receive?(line: Line, root: Root): Promise<Got>;
	/** How long between two looks for what came in, in milliseconds. */
	readonly every?: number;
}

/** The words of an error, for a person. */
export const wordsOf = (error: unknown): string =>
	(error instanceof Error ? error.message : String(error)).slice(0, 300);
