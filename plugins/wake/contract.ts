// The routine kind (`ronsanzone.wake.routine`): an instruction and when a session's agent is woken with it. Its runs are
// the server's to start and to follow. Data only.
import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { wakePlugin } from "./plugin.ts";
import { Schedule } from "./schedule.ts";

/** The most routines one session holds. */
export const ROUTINES_MAX = 20;
/** The past runs a routine keeps. */
export const HISTORY = 20;

/**
 * One time a routine came due, or was run by hand.
 * - `sending`: on its way to the session, sent again under its id until it is there; `waiting`: the agent has it.
 * - `done`: the agent answered (`said`); `failed`, `stopped`: its run ended without (`said`: why).
 * - `unfinished`: no answer within the time a run is waited for.
 * - `missed`: it came due while nothing could run it, too long ago to be run late; `skipped`: while the run before it
 *   was still under way.
 */
export const Run = obj({
	id: str(),
	due: int(),
	at: int(),
	/** When the session had it. */
	sent: nullable(int()),
	manual: bool(),
	state: oneOf("sending", "waiting", "done", "failed", "stopped", "unfinished", "missed", "skipped"),
	said: str(),
	ended: nullable(int()),
});
export type Run = Static<typeof Run>;

export const Routine = obj({
	instruction: str(),
	schedule: Schedule,
	paused: bool(),
	/** When it is due next; `null`: never again, or paused. */
	next: nullable(int()),
	running: nullable(Run),
	/** Newest first. */
	history: arr(Run),
});
export type Routine = Static<typeof Routine>;

/** A schedule as it is given: without a zone, times are the server's. */
export const ScheduleInput = union([
	obj({
		kind: oneOf("days"),
		days: arr(oneOf("mon", "tue", "wed", "thu", "fri", "sat", "sun"), { min: 1, max: 7 }),
		time: str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" }),
		zone: opt(str({ min: 1, max: 100 })),
	}),
	obj({ kind: oneOf("every"), minutes: int({ min: 5, max: 7 * 24 * 60 }) }),
	obj({
		kind: oneOf("once"),
		at: str({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$" }),
		zone: opt(str({ min: 1, max: 100 })),
	}),
]);
export type ScheduleInput = Static<typeof ScheduleInput>;
export const Instruction = str({ min: 1, max: 10_000 });

export const RoutineKind = wakePlugin.thing("routine", {
	version: 1,
	// People ask their agent for one: it knows the session, and says back what it saved.
	make: { atLeast: editor, for: "agents" },
	state: { routine: Routine },
	methods: {
		/** Changes the fields given; a new schedule starts from now. */
		change: method(obj({ instruction: opt(Instruction), schedule: opt(ScheduleInput) })),
		setPaused: method(obj({ paused: bool() })),
		/** Runs it now, beside its schedule. */
		runNow: method(obj({})),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["routine"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "change", "setPaused", "runNow"],
			atLeast: editor,
		},
	},
	input: obj({ instruction: Instruction, schedule: ScheduleInput }),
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
