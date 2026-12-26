// The coordinator kind (`ronsanzone.projects.coordinator`): one per project. Its plan holds the project's aim, the goals the
// coordinator session works towards, the workers it started and what it offers to start. Data only.
import {
	arr,
	bool,
	type IdOf,
	int,
	nullable,
	obj,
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

export const Worker = obj({
	session: SessionId,
	name: str(),
	/** The tool call that started it: the same call again starts nothing. */
	call: str(),
	goal: nullable(str()),
	/** Given work it has not come back from. */
	awaiting: bool(),
	/** What it says it is doing, in a line. */
	note: str(),
	startedAt: int(),
	/** What it last came to. */
	last: nullable(News),
	/** What the coordinator is still to hear of it, oldest first: in no batch yet. The newest few; see `more`. */
	news: arr(News),
	/** How many older than `news` were let go, to keep the board small. */
	more: int(),
	/** The newest answer and the newest failure or stop already taken in. */
	seen: obj({ answered: int(), ended: int() }),
	/** The coordinator stopped it: its stop is no news. */
	stopping: bool(),
	outgoing: arr(Outgoing),
});
export type Worker = Static<typeof Worker>;

export const WakeEntry = projectsPlugin.entry<Wake>("wake");

/** Offers a person pressed Start on, as their message shows them. */
export type Pressed = { readonly titles: string[] };
export const PressedEntry = projectsPlugin.entry<Pressed>("pressed");

/** A worker's brief as its chat shows it: the coordinator's words and the goal's title. */
export type Brief = { readonly brief: string; readonly goal: string | null };
export const BriefEntry = projectsPlugin.entry<Brief>("brief");

export const Plan = obj({
	coordinator: nullable(SessionId),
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
	limit: DEFAULT_LIMIT,
	aim: "",
	goals: [],
	workers: [],
	offers: [],
	batch: null,
	newsAt: null,
	batchedAt: 0,
};

/** Version 3: a worker's news is a list, so that none takes another's place before the coordinator heard it. */
export const CoordinatorKind = CoordinatorKindV2.evolve((e) => e.state("plan", Plan));

export type CoordinatorId = IdOf<typeof CoordinatorKind>;
export const CoordinatorId = str<CoordinatorId>();
