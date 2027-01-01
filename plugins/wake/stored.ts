// What older versions stored, as it is now. Pure.
import { type Automation, HISTORY, type Run } from "./contract.ts";
import type { RoutineV1, RunV1 } from "./stored-v1.ts";
import type { AutomationV2, StoredRunV2 } from "./stored-v2.ts";
import type { AutomationV3, StoredRunV3 } from "./stored-v3.ts";

const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function triggerFromV1({ schedule }: RoutineV1): AutomationV2["trigger"] {
	if (schedule.kind === "every") return { kind: "every", seconds: schedule.minutes * 60 };
	if (schedule.kind === "once") return schedule;
	const [hour, minute] = schedule.time.split(":").map(Number);
	const days = [...new Set(schedule.days.map((day) => WEEK.indexOf(day)))].sort((a, b) => a - b);
	const cron = `${minute} ${hour} * * ${days.length === 7 ? "*" : days.join(",")}`;
	return { kind: "cron", cron, zone: schedule.zone };
}

export function fromV1(old: RoutineV1): AutomationV2 {
	const run = ({ id, due, at, manual, state, said, ended }: RunV1): StoredRunV2 => ({
		...{ id, due, at, manual, said, ended, conversation: null, send: null },
		state: state === "sending" || state === "waiting" ? "running" : state,
	});
	return {
		action: { kind: "prompt", prompt: old.instruction, to: { kind: "session" } },
		trigger: triggerFromV1(old),
		expires: null,
		timeout: null,
		paused: old.paused,
		why: "",
		state: null,
		runs: old.history.filter(({ state }) => state !== "missed" && state !== "skipped").length,
		failures: 0,
		next: old.next,
		running: old.running === null ? null : run(old.running),
		history: old.history.map(run),
	};
}

/** Version 0.3 kept due times that were skipped or missed as runs of their own: now they are counted. */
export function fromV2({ history, running, ...old }: AutomationV2): AutomationV3 {
	const kept = (run: StoredRunV2, state: StoredRunV3["state"]): StoredRunV3 => ({
		...run,
		state,
		leg: run.at,
		entry: null,
		skipped: 0,
		missed: 0,
	});
	const runs: StoredRunV3[] = [];
	let skipped = 0;
	let missed = 0;
	for (const run of [...history].reverse()) {
		if (run.state === "skipped") skipped++;
		else if (run.state === "missed") missed++;
		else {
			runs.unshift({ ...kept(run, run.state), skipped, missed });
			skipped = 0;
			missed = 0;
		}
	}
	return {
		...old,
		missed,
		running: running === null ? null : { ...kept(running, "running"), skipped },
		history: runs.slice(0, HISTORY),
	};
}

/** Before 0.6 nothing was called from outside, and a missing tool was a failure. */
export function fromV3(old: AutomationV3): Automation {
	const kept = (run: StoredRunV3): Run => ({ ...run, event: null });
	return {
		...old,
		...{ waits: null, waiting: 0 },
		running: old.running === null ? null : kept(old.running),
		history: old.history.map(kept),
	};
}
