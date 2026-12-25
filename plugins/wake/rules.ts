// What becomes of a routine as time passes, pure: what a due time does, when a run has ended, what the agent reads.
import { HISTORY, type Routine, type Run } from "./contract.ts";
import { nextAfter, stamp, zoneOf } from "./schedule.ts";

const MINUTE = 60_000;
/** How late a repeating routine still runs; one asked for once always does. */
export const LATE = 4 * 60 * MINUTE;
/** How long a run is waited for, so one that hangs doesn't hold up every later one. */
export const PATIENCE = 6 * 60 * MINUTE;
/** A session that rests this long has ended its run: between two queued inputs it rests for a moment only. */
export const SETTLE = 3_000;

/** A session as the things layer shows it (`SessionSummary`). */
export type Facts = {
	readonly run: "idle" | "busy" | "failed" | "stopped";
	readonly reason?: string | undefined;
	readonly busy: number;
	readonly answeredAt: number;
};

const kept = (routine: Routine, run: Run): Routine => ({
	...routine,
	history: [run, ...routine.history].slice(0, HISTORY),
});

/** `routine` once `now` is past its next time: a run under way, or one it did not make noted. */
export function dueAt(routine: Routine, id: string, now: number): Routine {
	const due = routine.next;
	if (routine.paused || due === null || due > now) return routine;
	const next = nextAfter(routine.schedule, now);
	const run = { id, due, at: now, sent: null, manual: false, said: "", ended: null };
	if (routine.running !== null) {
		return kept({ ...routine, next }, { ...run, state: "skipped", ended: now });
	}
	if (routine.schedule.kind !== "once" && now - due > LATE) {
		return kept({ ...routine, next }, { ...run, state: "missed", ended: now });
	}
	return { ...routine, next, running: { ...run, state: "sending" } };
}

/** `routine` with a run started by hand. */
export const byHand = (routine: Routine, id: string, now: number): Routine => ({
	...routine,
	running: { id, due: now, at: now, sent: null, manual: true, state: "sending", said: "", ended: null },
});

/** How the run under way ended, by the session's facts; `undefined`: it hasn't. */
export function endOf(
	run: Run,
	facts: Facts | undefined,
	now: number,
): Extract<Run["state"], "done" | "failed" | "stopped" | "unfinished"> | undefined {
	if (now - run.at > PATIENCE) return "unfinished";
	if (run.sent === null || facts === undefined || facts.busy > 0 || facts.run === "busy") return undefined;
	if (facts.run === "idle") {
		return facts.answeredAt > run.at && now - facts.answeredAt >= SETTLE ? "done" : undefined;
	}
	// A failure has no time of its own. A run sent sets the session to work at once: at rest this long after, it is this
	// run's, not one from before.
	return now - run.sent >= SETTLE ? facts.run : undefined;
}

/** `routine` with the run under way ended. */
export function ended(routine: Routine, state: Run["state"], said: string, now: number): Routine {
	if (routine.running === null) return routine;
	return kept({ ...routine, running: null }, { ...routine.running, state, said, ended: now });
}

/** `routine` on or off, or with another schedule: due next as counted from `now`. */
export const resumed = (routine: Routine, now: number): Routine => ({
	...routine,
	next: routine.paused ? null : nextAfter(routine.schedule, now),
});

/** Whole minutes from when `run` was due to when it started. */
export const lateBy = (run: Run) => Math.floor((run.at - run.due) / MINUTE);

/** What the agent reads. */
export function wakeText(name: string, { instruction, schedule }: Routine, run: Run): string {
	const late = lateBy(run);
	const when = run.manual
		? "run by hand"
		: `due ${stamp(run.due, zoneOf(schedule))}${late > 0 ? `, ${late} minutes late` : ""}`;
	return [
		`Routine "${name}", ${when}:`,
		"",
		instruction,
		"",
		"(This session's routine started this, not a person's message: nobody may be here. Don't wait for an answer you " +
			"can do without. If something keeps you from doing it, say what, plainly, in your answer.)",
	].join("\n");
}
