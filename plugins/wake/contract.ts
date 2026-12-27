// The automation kind (`ronsanzone.wake.routine`): what to do, when, and what came of it. Its runs are the server's to
// start and the session worker's to do. Data only.
import {
	arr,
	bool,
	type IdOf,
	int,
	type JsonValue,
	nullable,
	obj,
	oneOf,
	opt,
	type Schema,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { RoutineKindV1 } from "./contract-v1.ts";
import { wakePlugin } from "./plugin.ts";
import { Trigger } from "./trigger.ts";

/** Any JSON. */
export const Json = unknown() as Schema<JsonValue>;
/** The most automations one session holds. */
export const AUTOMATIONS_MAX = 50;
/** The past runs an automation keeps. */
export const HISTORY = 20;

/** Who gets a prompt: the session's own agent, or a new one that knows nothing but the prompt. */
export const Target = union([obj({ kind: oneOf("session") }), obj({ kind: oneOf("fresh"), model: opt(ModelChoice) })]);
export type Target = Static<typeof Target>;
const Text = str({ min: 1, max: 20_000 });
export const Prompt = obj({ prompt: Text, to: Target });
export type Prompt = Static<typeof Prompt>;

/**
 * What a run does. A `prompt` starts an agent; `shell` and `code` use no model. Code is JavaScript with the agent's
 * tools; what it answers is a `CodeResult`.
 */
export const Action = union([
	obj({ kind: oneOf("prompt"), prompt: Text, to: Target }),
	obj({ kind: oneOf("shell"), command: Text }),
	obj({ kind: oneOf("code"), code: str({ min: 1, max: 60_000 }) }),
]);
export type Action = Static<typeof Action>;

/** What code may answer: state for its next run, that it is done for good, and a prompt to hand on. */
export type CodeResult = { readonly state?: JsonValue; readonly done?: boolean; readonly send?: Prompt };

/**
 * One time an automation came due, or was run by hand.
 * - `running`: under way, `send` the prompt its code handed on, once it did.
 * - `done`; `failed`, `stopped`: it ended without an answer (`said`: why).
 * - `unfinished`: no answer within the time a run is waited for.
 * - `missed`: it came due while nothing could run it, too long ago to be run late; `skipped`: while the run before it
 *   was still under way.
 */
export const Run = obj({
	id: str(),
	due: int(),
	at: int(),
	manual: bool(),
	state: oneOf("running", "done", "failed", "stopped", "unfinished", "missed", "skipped"),
	said: str(),
	ended: nullable(int()),
	/** The conversation it ran in, where that isn't the session's own. */
	conversation: nullable(str()),
	send: nullable(Prompt),
});
export type Run = Static<typeof Run>;

/** What is set of an automation. */
export const Defined = {
	action: Action,
	trigger: Trigger,
	/** When it stops for good. */
	expires: nullable(int()),
	/** The seconds a run may take. */
	timeout: nullable(int()),
};

export const Automation = obj({
	...Defined,
	paused: bool(),
	/** Why it paused itself; empty: it didn't. */
	why: str(),
	/** What its code keeps from run to run. */
	state: Json,
	runs: int(),
	/** Runs failed in a row. */
	failures: int(),
	/** When it is due next; `null`: never again, or paused. */
	next: nullable(int()),
	running: nullable(Run),
	/** Newest first. */
	history: arr(Run),
});
export type Automation = Static<typeof Automation>;

const Wall = str({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$" });
const Zone = opt(str({ min: 1, max: 100 }));
/** A trigger as it is given: without a zone, times are the server's; `in` counts from now. */
export const TriggerInput = union([
	obj({ kind: oneOf("in"), minutes: int({ min: 1, max: 366 * 24 * 60 }) }),
	obj({ kind: oneOf("once"), at: Wall, zone: Zone }),
	obj({ kind: oneOf("every"), seconds: int({ min: 15, max: 31 * 24 * 60 * 60 }) }),
	obj({ kind: oneOf("cron"), cron: str({ min: 9, max: 200 }), zone: Zone }),
]);
export type TriggerInput = Static<typeof TriggerInput>;
export const ActionInput = union([
	obj({ kind: oneOf("prompt"), prompt: Text, to: opt(Target) }),
	obj({ kind: oneOf("shell"), command: Text }),
	obj({ kind: oneOf("code"), code: str({ min: 1, max: 60_000 }) }),
]);
export type ActionInput = Static<typeof ActionInput>;

const Timeout = int({ min: 1, max: 6 * 60 * 60 });
/** What a make takes; `expires` is a wall-clock time of the server's zone. */
export const MakeFields = {
	action: ActionInput,
	trigger: TriggerInput,
	expires: opt(Wall),
	timeout: opt(Timeout),
	state: opt(Json),
};
/** What a change takes: the fields given change, `null` takes one away. */
export const ChangeFields = {
	action: opt(ActionInput),
	trigger: opt(TriggerInput),
	expires: opt(nullable(Wall)),
	timeout: opt(nullable(Timeout)),
	state: opt(Json),
};
const ChangeOf = obj(ChangeFields);
export type Change = Static<typeof ChangeOf>;

export const RoutineKind = RoutineKindV1.evolve((e) => e.state("routine", Automation).args("change", ChangeOf), {
	input: obj(MakeFields),
});
export type RoutineId = IdOf<typeof RoutineKind>;
export const RoutineId = str<RoutineId>();

/** A run as the session's transcript shows it. */
export type Woken = {
	readonly instruction: string;
	readonly due: number;
	readonly late: number;
	readonly manual: boolean;
};
export const WokenEntry = wakePlugin.entry<Woken>("woken");
