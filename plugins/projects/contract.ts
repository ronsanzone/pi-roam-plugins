// The coordinator kind (`ronsanzone.projects.coordinator`): one per project. Its plan holds the project's aim, the goals the
// coordinator session works towards, the workers it started and what it offers to start. Data only.
import {
	arr,
	bool,
	type IdOf,
	int,
	nullable,
	obj,
	oneOf,
	opt,
	type SessionId as Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { DEFAULT_LIMIT, News, Outgoing } from "./contract-v1.ts";
import {
	Batch,
	CoordinatorKindV2,
	Goal,
	GoalArgs,
	GoalKey,
	GoalToolArgs,
	Offer,
	OfferArgs,
	StartArgs,
	Wake,
} from "./contract-v2.ts";
import { projectsPlugin } from "./plugin.ts";

export {
	Batch,
	DEFAULT_LIMIT,
	Goal,
	GoalArgs,
	GoalKey,
	GoalToolArgs,
	News,
	Offer,
	OfferArgs,
	Outgoing,
	StartArgs,
	Wake,
};
export type { Session };

/**
 * Something the coordinator is to hear of a worker: what it came to, or that its session was archived or deleted
 * (`said` is empty then).
 */
export const Told = obj({
	kind: oneOf("finished", "failed", "stopped", "archived", "deleted"),
	at: int({ min: 0 }),
	/** The start of its answer, or why its run failed. */
	said: str(),
	/** An answer to what a person wrote to the worker themselves, not to the coordinator's message. */
	person: bool(),
});
export type Told = Static<typeof Told>;

export const Worker = obj({
	session: SessionId,
	name: str(),
	/** The tool call that started it: the same call again starts nothing. */
	call: str(),
	goal: nullable(str()),
	/** At work: given work it has not come back from, or seen at work on a run someone else started in its session. */
	awaiting: bool(),
	/**
	 * The coordinator handed it the work it is at: it counts until its news comes. Not so one only seen at work, which
	 * is at work for as long as its session is.
	 */
	handed: bool(),
	/** What it says it is doing, in a line. */
	note: str(),
	startedAt: int(),
	/** What it last came to. */
	last: nullable(News),
	/** What the coordinator is still to hear of it, oldest first: in no batch yet. The newest few; see `more`. */
	news: arr(Told),
	/** How many older than `news` were let go, to keep the board small. */
	more: int(),
	/** The newest answer and the newest failure or stop already taken in. */
	seen: obj({ answered: int(), ended: int() }),
	/** The coordinator stopped it: its stop is no news. */
	stopping: bool(),
	/** What waits to be sent to it. An archived one keeps it, for when a person restores it. */
	outgoing: arr(Outgoing),
	/**
	 * A person archived its session, or deleted it: it is not at work, nothing reaches it, and only a person brings an
	 * archived one back.
	 */
	away: nullable(oneOf("archived", "deleted")),
});
export type Worker = Static<typeof Worker>;

export const WakeEntry = projectsPlugin.entry<Wake>("wake");

/** Offers a person pressed Start on, as their message shows them. */
export type Pressed = { readonly titles: string[] };
export const PressedEntry = projectsPlugin.entry<Pressed>("pressed");

/** A worker's brief as its chat shows it: the coordinator's words and the goal's title. */
export type Brief = { readonly brief: string; readonly goal: string | null };
export const BriefEntry = projectsPlugin.entry<Brief>("brief");

/**
 * A model choice as the plan keeps it: plain texts, so that a new thinking level of Pi Roam's changes nothing stored.
 * Checked as a `ModelChoice` when used.
 */
export const KeptModel = obj({ provider: str(), model: str(), thinking: str() });

export const Plan = obj({
	coordinator: nullable(SessionId),
	/** The model its session was made with, for one made anew; `null`: the project's. */
	model: nullable(KeptModel),
	/**
	 * A new coordinator session in place of one that was deleted: `making` from before it is made until it is written
	 * down here, so that a server stopped in between finds it again; `unsaid` until a wake-up told it that it took over.
	 */
	takeover: oneOf("none", "making", "unsaid"),
	/**
	 * When the take-over under way was marked `making`; 0: none is. A session found later is the one that take-over made
	 * only if it was made after this (a session's id says when).
	 */
	markedAt: int(),
	limit: int(),
	/** What the project is for, in the person's words; empty: not said. */
	aim: str(),
	goals: arr(Goal),
	workers: arr(Worker),
	offers: arr(Offer),
	/** The batch being sent to the coordinator; kept until its send is known to have landed. */
	batch: nullable(Batch),
	/** When the oldest news not in a batch yet was taken in, and when the last batch was put together. */
	newsAt: nullable(int()),
	batchedAt: int(),
});
export type Plan = Static<typeof Plan>;
export const EMPTY: Plan = {
	coordinator: null,
	model: null,
	takeover: "none",
	markedAt: 0,
	limit: DEFAULT_LIMIT,
	aim: "",
	goals: [],
	workers: [],
	offers: [],
	batch: null,
	newsAt: null,
	batchedAt: 0,
};

/** The most answers `report` reads at once. */
export const REPORT_MAX = 10;

/**
 * Version 3: a worker's news is a list, so that none takes another's place before the coordinator heard it, and a
 * worker whose session was archived or deleted is `away`; `report` reads more than the newest answer (`last`);
 * the plan knows of a coordinator session made anew.
 */
export const CoordinatorKind = CoordinatorKindV2.evolve((e) =>
	e.state("plan", Plan).args("report", obj({ session: SessionId, last: opt(int({ min: 1, max: REPORT_MAX })) })),
);

/**
 * A person's own icon for a project, in their sidebar alone, as `glyphs.ts` writes it (`rocket:coral`). The fallback,
 * the empty text, is stored as no mark: the folder.
 */
export const IconMark = projectsPlugin.mark("icon", str({ max: 64 }), "");

export type CoordinatorId = IdOf<typeof CoordinatorKind>;
export const CoordinatorId = str<CoordinatorId>();
