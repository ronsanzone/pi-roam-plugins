// The automation kind (`ronsanzone.wake.routine`, its name since version 0.1): what to do, when, and what came of it.
// Its runs are the server's to start and the session worker's to do. Data only.
import {
	arr,
	bool,
	described,
	editor,
	type IdOf,
	int,
	type JsonValue,
	method,
	nullable,
	num,
	obj,
	oneOf,
	opt,
	type Schema,
	type Static,
	str,
	union,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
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
/** The characters a prompt may have. */
export const PROMPT_MAX = 20_000;
const Text = str({ min: 1, max: PROMPT_MAX });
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
/** The words of an action: its prompt, command or code. */
export const bodyOf = (action: Action): string =>
	action.kind === "prompt" ? action.prompt : action.kind === "code" ? action.code : action.command;

/** What code may answer: state for its next run, that it is done for good, and a prompt to hand on. */
export type CodeResult = { readonly state?: JsonValue; readonly done?: boolean; readonly send?: Prompt };

/**
 * One time an automation ran.
 * - `running`: under way, `send` the prompt its code handed on, once it did.
 * - `done`; `failed`, `stopped`: it ended without an answer (`said`: why).
 * - `unfinished`: it had no end within the time a run is waited for.
 */
export const Run = obj({
	id: str(),
	due: int(),
	at: int(),
	/** When what is under way began: the run itself, or the prompt its code handed on. */
	leg: int(),
	manual: bool(),
	state: oneOf("running", "done", "failed", "stopped", "unfinished"),
	said: str(),
	ended: nullable(int()),
	/** The conversation it runs in, where that isn't the session's own, and the entry it begins at. */
	conversation: nullable(str()),
	entry: nullable(int()),
	send: nullable(Prompt),
	/** Due times that passed while it was under way. */
	skipped: int(),
	/** Due times before it that nothing could run, too long ago to be run late. */
	missed: int(),
	/** The call of its address that started it. */
	event: nullable(obj({ id: str(), at: int() })),
});
export type Run = Static<typeof Run>;

/** What is set of an automation. */
export const Defined = {
	action: Action,
	trigger: Trigger,
	/** When it stops for good. */
	expires: nullable(int()),
	/** The seconds a run may take; `null`: `LIMIT` where there is one. */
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
	/** Due times missed since the last run. */
	missed: int(),
	/** The tool its code lacks, and since when: its runs count for nothing meanwhile, for `GRACE` at most. */
	waits: nullable(obj({ for: str(), since: int() })),
	/** The calls of its address that wait, the one under way among them. */
	waiting: int(),
	/** When it is due next; `null`: never again, or paused, or its address isn't called. */
	next: nullable(int()),
	running: nullable(Run),
	/** Newest first. */
	history: arr(Run),
});
export type Automation = Static<typeof Automation>;

const words = (max: number) => opt(str({ min: 1, max }));
/**
 * A trigger and an action as people and agents give them, read by `given.ts`, which says in words what is wrong: one
 * plain object each, so that a slip in one field isn't told as another kind.
 */
export const TriggerGiven = obj({
	kind: oneOf("in", "once", "every", "days", "cron", "event"),
	seconds: opt(num()),
	minutes: opt(num()),
	hours: opt(num()),
	at: opt(described(str({ max: 40 }), 'once: a wall-clock time, "2027-01-31T17:00"')),
	time: opt(described(str({ max: 10 }), 'days: "08:00"')),
	days: opt(described(arr(str({ max: 12 }), { max: 7 }), 'days: ["mon", "fri"]; left out: every day')),
	cron: opt(described(str({ max: 200 }), 'cron: "0 8 * * 1-5"')),
	zone: opt(described(str({ max: 100 }), "once, days, cron: America/New_York; left out: this machine's")),
});
export type TriggerGiven = Static<typeof TriggerGiven>;
export const ActionGiven = obj({
	kind: oneOf("prompt", "shell", "code"),
	prompt: words(20_000),
	command: words(20_000),
	code: words(60_000),
	to: opt(described(oneOf("session", "fresh"), "prompt: you (left out), or a new agent each time")),
	model: opt(nullable(ModelChoice)),
});
export type ActionGiven = Static<typeof ActionGiven>;

/** Where an automation is called that waits for that: from this machine, and from outside where there is a way. */
export const Address = obj({ here: str(), outside: nullable(str()) });
export type Address = Static<typeof Address>;

/** When it ends: a wall-clock time of the server's zone, as an agent gives it, or a moment, as the page does. */
const Ends = opt(nullable(union([str({ max: 40 }), int()])));
/** What a make takes; `timeout` is seconds. */
export const MakeGiven = obj({
	action: ActionGiven,
	trigger: TriggerGiven,
	expires: Ends,
	timeout: opt(nullable(num())),
	state: opt(Json),
});
export type MakeGiven = Static<typeof MakeGiven>;
/** What a change takes: the fields given change, `null` takes one away. */
export const ChangeGiven = obj({
	action: opt(ActionGiven),
	trigger: opt(TriggerGiven),
	expires: Ends,
	timeout: opt(nullable(num())),
	state: opt(Json),
});
export type ChangeGiven = Static<typeof ChangeGiven>;

export const AutomationKind = wakePlugin.thing("routine", {
	version: 4,
	// People make one on the Automations page or ask their agent; "+ New" has no form for it.
	make: { atLeast: editor, for: "agents" },
	/** `null` while it is on its way. */
	state: { automation: nullable(Automation) },
	methods: {
		change: method(ChangeGiven),
		setPaused: method(obj({ paused: bool() })),
		/** Runs it now, beside its schedule. */
		runNow: method(obj({})),
		/** Stops the run under way; its schedule goes on. */
		stop: method(obj({})),
		/** Its address, which whoever knows may call: here alone, never in its state. With `renew` another, the old one dead. */
		address: method(obj({ renew: opt(bool()) }), Address),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["automation"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "change", "setPaused", "runNow", "stop", "address"],
			atLeast: editor,
		},
	},
	input: MakeGiven,
});
export type AutomationId = IdOf<typeof AutomationKind>;
export const AutomationId = str<AutomationId>();

/** A run as the session's transcript shows it. */
export type Woken = {
	readonly instruction: string;
	readonly due: number;
	readonly late: number;
	readonly manual: boolean;
	/** Its address was called. */
	readonly event?: boolean;
};
export const WokenEntry = wakePlugin.entry<Woken>("woken");
/** What the transcript shows, starting nothing, when an automation needs someone. */
export type Trouble = {
	readonly automation: string;
	readonly name: string;
	readonly why: string;
	readonly said: string;
};
export const TroubleEntry = wakePlugin.entry<Trouble>("trouble");
