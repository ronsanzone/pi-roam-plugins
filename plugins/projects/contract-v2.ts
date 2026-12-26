// The coordinator kind as version 2 had it, from 0.2.0 to 0.3.1: the plan stored rows of then and its holders have, and
// what later versions kept of it (goals, offers, the wake-up's entry, the tools' arguments). Never changed.
import {
	arr,
	bool,
	int,
	nul,
	nullable,
	obj,
	oneOf,
	opt,
	participant,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { CoordinatorKindV1, News, Outgoing } from "./contract-v1.ts";
import { messages } from "./messages.ts";

/** An outcome the coordinator works towards until it is done, dropped or waits for the person. */
export const Goal = obj({
	/** A short key the coordinator picks: `themes`. */
	id: str(),
	title: str(),
	/** What done means. */
	done: str(),
	state: oneOf("active", "waiting", "done", "dropped"),
	/** The coordinator's saved next step. */
	next: str(),
	/** The question for the person while `waiting`. */
	ask: str(),
	/** The Question put to the person for it; empty: none. */
	request: str(),
	/** What came of it, once `done`. */
	result: str(),
	createdAt: int(),
	updatedAt: int(),
	/** The coordinator was reminded that nothing moves here; one reminder until something does. */
	nudged: bool(),
});
export type Goal = Static<typeof Goal>;

export const WorkerV2 = obj({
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
	last: nullable(News),
	/** `last` is not in a batch yet. */
	unheard: bool(),
	/** The newest answer and the newest failure or stop already taken in. */
	seen: obj({ answered: int(), ended: int() }),
	/** The coordinator stopped it: its stop is no news. */
	stopping: bool(),
	outgoing: arr(Outgoing),
});
export type WorkerV2 = Static<typeof WorkerV2>;

/** Work the coordinator offers to start. */
export const Offer = obj({
	id: str(),
	title: str(),
	why: str(),
	/** `replaced`: the coordinator offered something else before the person chose. */
	state: oneOf("offered", "started", "dismissed", "replaced"),
});
export type Offer = Static<typeof Offer>;

/** What a wake-up shows in the transcript: the workers' news and the goals nothing moves on. */
export const Wake = obj({
	items: arr(
		obj({
			session: SessionId,
			name: str(),
			kind: oneOf("finished", "failed", "stopped"),
			said: str(),
			goal: nullable(str()),
		}),
	),
	more: int(),
	stalled: arr(obj({ id: str(), title: str(), next: str() })),
});
export type Wake = Static<typeof Wake>;

export const Batch = obj({ id: str(), text: str(), wake: Wake });
export type Batch = Static<typeof Batch>;

export const PlanV2 = obj({
	coordinator: nullable(SessionId),
	limit: int(),
	/** What the project is for, in the person's words; empty: not said. */
	aim: str(),
	goals: arr(Goal),
	workers: arr(WorkerV2),
	offers: arr(Offer),
	/** The batch being sent to the coordinator; kept until its send is known to have landed. */
	batch: nullable(Batch),
	/** When the oldest news not in a batch yet was taken in, and when the last batch was put together. */
	newsAt: nullable(int()),
	batchedAt: int(),
});
export type PlanV2 = Static<typeof PlanV2>;

const Line = str({ max: 300 });
const Text = str({ min: 1, max: 40_000 });
export const GoalKey = str({ min: 1, max: 40, pattern: "^[a-z0-9][a-z0-9-]*$" });

const START = {
	name: str({ min: 1, max: 120 }),
	brief: Text,
	goal: opt(GoalKey),
	folder: opt(str({ min: 1, max: 1_000 })),
	model: opt(ModelChoice),
};
export const StartArgs = obj(START);
const GOAL = {
	id: GoalKey,
	title: opt(str({ min: 1, max: 120 })),
	done: opt(Line),
	state: opt(oneOf("active", "waiting", "done", "dropped")),
	next: opt(Line),
	ask: opt(Line),
	result: opt(Line),
};
export const GoalArgs = obj({ ...GOAL, request: opt(str()) });
/** What the tool takes: the question\'s choices go to its Question. */
export const GoalToolArgs = obj({ ...GOAL, choices: opt(arr(str({ min: 1, max: 200 }), { min: 2, max: 6 })) });
export const OfferArgs = arr(obj({ title: str({ min: 1, max: 120 }), why: Line }), { max: 6 });

export const CoordinatorKindV2 = CoordinatorKindV1.evolve(
	(e) =>
		e
			.addState("plan", PlanV2)
			.addMethod("begin", obj({ ...START, call: str() }), obj({ session: SessionId }))
			.addMethod("saveGoal", GoalArgs, nul())
			.addMethod("offer", obj({ offers: OfferArgs }), obj({ ids: arr(str()) }))
			.addMethod("note", obj({ text: str({ min: 1, max: 160 }) }), nul())
			.addMethod("setAim", obj({ aim: Line }), nul())
			.addMethod("takeOffers", obj({ ids: arr(str(), { min: 1, max: 6 }) }), nul())
			.addMethod("dismissOffers", obj({ ids: arr(str(), { min: 1, max: 6 }) }), nul())
			.changeTick("read", { gives: ["board", "plan"] })
			.changeTick("run", {
				gives: ["read", "start", "tell", "report", "stop", "begin", "saveGoal", "offer", "note"],
			})
			.addTick("steer", {
				label: messages.message("tickSteer"),
				gives: ["read", "takeOffers", "dismissOffers"],
			})
			.changeTick("edit", { gives: ["steer", "setLimit", "setAim"] }),
	{ for: { steer: "people" }, atLeast: { steer: participant } },
);
