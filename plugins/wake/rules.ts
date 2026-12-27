// What becomes of an automation as time passes, pure: what a due time does, what a run's end does, what the agent reads.
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { type Action, type Automation, type CodeResult, HISTORY, type Prompt, type Run } from "./contract.ts";
import type { RoutineV1, RunV1, ScheduleInput } from "./contract-v1.ts";
import { AGENT_EVERY_MIN, nextAfter, stamp, type Trigger, zoneOf } from "./trigger.ts";

const MINUTE = 60_000;
/** How late a repeating automation still runs; one asked for once always does. */
export const LATE = 4 * 60 * MINUTE;
/** How long a run is waited for, so one that hangs doesn't hold up every later one. */
export const PATIENCE = 6 * 60 * MINUTE;
/** Failures in a row after which an automation pauses itself. */
export const FAILURES_MAX = 5;

const kept = (automation: Automation, run: Run): Automation => ({
	...automation,
	history: [run, ...automation.history].slice(0, HISTORY),
});
/** `next`, unless `automation` has expired by then. */
const within = ({ expires }: Automation, next: number | null) =>
	next === null || (expires !== null && next > expires) ? null : next;

/** What an automation starts as. */
export const made = (
	given: Pick<Automation, "action" | "trigger" | "expires" | "timeout" | "state">,
	now: number,
): Automation =>
	resumed({ ...given, paused: false, why: "", runs: 0, failures: 0, next: null, running: null, history: [] }, now);

const started = (id: string, due: number, now: number, manual: boolean): Run => ({
	id,
	due,
	at: now,
	manual,
	state: "running",
	said: "",
	ended: null,
	conversation: null,
	send: null,
});

/** `automation` once `now` is past its next time: a run under way, or one it did not make noted. */
export function dueAt(automation: Automation, id: string, now: number): Automation {
	const due = automation.next;
	if (automation.paused || due === null || due > now) return automation;
	const next = within(automation, nextAfter(automation.trigger, now, due));
	const run = started(id, due, now, false);
	if (automation.running !== null) return kept({ ...automation, next }, { ...run, state: "skipped", ended: now });
	if (automation.trigger.kind !== "once" && now - due > LATE)
		return kept({ ...automation, next }, { ...run, state: "missed", ended: now });
	return { ...automation, next, running: run };
}

/** `automation` with a run started by hand. */
export const byHand = (automation: Automation, id: string, now: number): Automation => ({
	...automation,
	running: started(id, now, now, true),
});

/** What a run came to. */
export type Outcome = {
	readonly state: "done" | "failed" | "stopped" | "unfinished";
	readonly said: string;
	readonly conversation: string | null;
	readonly result?: CodeResult | undefined;
};

/**
 * `automation` with what the run under way came to. Code that hands a prompt on isn't over: its state is kept in the
 * same write as the prompt, so a crash after it neither runs the code again nor loses the prompt.
 */
export function settled(automation: Automation, outcome: Outcome, now: number): Automation {
	const { running } = automation;
	if (running === null) return automation;
	const { result, state } = outcome;
	const told: Automation = {
		...automation,
		...(result?.state === undefined ? {} : { state: result.state }),
		...(result?.done === true ? { next: null, expires: Math.min(automation.expires ?? now, now) } : {}),
	};
	if (result?.send !== undefined) return { ...told, running: { ...running, said: outcome.said, send: result.send } };
	const failures = state === "failed" || state === "unfinished" ? automation.failures + 1 : 0;
	const gaveUp = failures >= FAILURES_MAX && !automation.paused;
	return kept(
		{
			...told,
			running: null,
			runs: automation.runs + 1,
			failures,
			...(gaveUp ? { paused: true, next: null, why: `${failures} runs failed in a row` } : {}),
		},
		{
			...running,
			state,
			said: outcome.said === "" ? running.said : outcome.said,
			conversation: outcome.conversation ?? running.conversation,
			ended: now,
		},
	);
}

/** `automation` on or off, or with another trigger: due next as counted from `now`. */
export const resumed = (automation: Automation, now: number): Automation => ({
	...automation,
	...(automation.paused ? {} : { why: "", failures: 0 }),
	next: automation.paused ? null : within(automation, nextAfter(automation.trigger, now) ?? forgotten(automation)),
});

/** When a reminder that was paused past its time was due: it is given late, not lost. */
const forgotten = ({ trigger, runs }: Automation) =>
	trigger.kind === "once" && runs === 0 ? nextAfter(trigger, 0) : null;

/** Why `action` can't be run by `trigger`; `undefined`: it can. */
export function tooOften(action: Action, trigger: Trigger): string | undefined {
	return action.kind === "prompt" && trigger.kind === "every" && trigger.seconds < AGENT_EVERY_MIN
		? "a prompt runs at most once a minute: use code to look more often, and let it send the prompt"
		: undefined;
}

/** Whole minutes from when `run` was due to when it started. */
export const lateBy = (run: Run) => Math.floor((run.at - run.due) / MINUTE);

/** What an agent reads. */
export function wakeText(name: string, { prompt, to }: Prompt, trigger: Trigger, run: Run): string {
	const late = lateBy(run);
	const when = run.manual
		? "run by hand"
		: `due ${stamp(run.due, zoneOf(trigger))}${late > 0 ? `, ${late} minutes late` : ""}`;
	const who =
		to.kind === "session"
			? "This session's automation started this, not a person's message"
			: "An automation started this, not a person's message, and your answer is kept with it";
	return [
		`Automation "${name}", ${when}:`,
		"",
		prompt,
		"",
		`(${who}: nobody may be here. Don't wait for an answer you can do without. If something keeps you from doing it, ` +
			"say what, plainly, in your answer.)",
	].join("\n");
}

/** What came back from code, checked; a text says what is wrong with it. */
export function resultOf(value: JsonValue): CodeResult | string {
	const wrong = "code must return nothing or { state?, done?, send?: { prompt, to? } }";
	if (value === null) return {};
	if (typeof value !== "object" || Array.isArray(value)) return `${wrong}, not ${JSON.stringify(value).slice(0, 200)}`;
	const { state, done, send, ...rest } = value as { [key: string]: JsonValue | undefined };
	const other = Object.keys(rest)[0];
	if (other !== undefined) return `${wrong}: it has no ${other}`;
	if (done !== undefined && typeof done !== "boolean") return `${wrong}: done is true or false`;
	const answer: CodeResult = { ...(state === undefined ? {} : { state }), ...(done === undefined ? {} : { done }) };
	if (send === undefined || send === null) return answer;
	const { prompt, to = { kind: "session" } } = send as { prompt?: JsonValue; to?: JsonValue };
	if (typeof prompt !== "string" || prompt.trim() === "") return `${wrong}: send needs a prompt`;
	const kind = (to as { kind?: JsonValue } | null)?.kind;
	if (kind !== "session" && kind !== "fresh")
		return `${wrong}: to is { kind: "session" } or { kind: "fresh", model? }`;
	return { ...answer, send: { prompt, to: to as Prompt["to"] } };
}

const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** A version 1 schedule as a trigger; one as a request gave it may lack its zone. */
export function triggerFromV1<Z extends string | undefined>(
	schedule: ScheduleInput,
):
	| { kind: "every"; seconds: number }
	| { kind: "once"; at: string; zone: Z }
	| { kind: "cron"; cron: string; zone: Z } {
	if (schedule.kind === "every") return { kind: "every", seconds: schedule.minutes * 60 };
	const zone = schedule.zone as Z;
	if (schedule.kind === "once") return { kind: "once", at: schedule.at, zone };
	const [hour, minute] = schedule.time.split(":").map(Number);
	const days = [...new Set(schedule.days.map((day) => WEEK.indexOf(day)))].sort((a, b) => a - b);
	return { kind: "cron", cron: `${minute} ${hour} * * ${days.length === 7 ? "*" : days.join(",")}`, zone };
}

/** What a holder of version 1 sees until it is on this one: that it is there, and its runs. */
export function toV1({ action, trigger, paused, next, running, history }: Automation): RoutineV1 {
	const run = ({ id, due, at, manual, state, said, ended }: Run): RunV1 => ({
		...{ id, due, at, manual, said, ended, sent: at },
		state: state === "running" ? "waiting" : state,
	});
	return {
		instruction: action.kind === "prompt" ? action.prompt : action.kind === "shell" ? action.command : action.code,
		schedule: trigger.kind === "once" ? trigger : { kind: "every", minutes: 60 },
		paused,
		next,
		running: running === null ? null : run(running),
		history: history.map(run),
	};
}

/** A version 1 routine as it is now. */
export function fromV1(old: RoutineV1): Automation {
	const run = ({ id, due, at, manual, state, said, ended }: RunV1): Run => ({
		...started(id, due, at, manual),
		state: state === "sending" || state === "waiting" ? "running" : state,
		said,
		ended,
	});
	return {
		action: { kind: "prompt", prompt: old.instruction, to: { kind: "session" } },
		trigger: triggerFromV1<string>(old.schedule),
		paused: old.paused,
		why: "",
		expires: null,
		timeout: null,
		state: null,
		runs: old.history.filter(({ state }) => state !== "missed" && state !== "skipped").length,
		failures: 0,
		next: old.next,
		running: old.running === null ? null : run(old.running),
		history: old.history.map(run),
	};
}
