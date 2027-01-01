// What the form holds of an automation while a person writes it, and what it gives back. Pure.
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type Automation, bodyOf, type ChangeGiven, type MakeGiven, type TriggerGiven } from "./contract.ts";
import { parseCron } from "./cron.ts";

export type When = "once" | "every" | "days" | "cron" | "event";
export type Does = "prompt" | "shell" | "code";
export const UNITS = { seconds: 1, minutes: 60, hours: 3_600, days: 86_400 } as const;
export type Unit = keyof typeof UNITS;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Each kind's own fields stay, so changing one's mind loses nothing. */
export type Draft = {
	readonly name: string;
	readonly when: When;
	readonly at: string;
	readonly count: string;
	readonly unit: Unit;
	readonly days: readonly number[];
	readonly time: string;
	readonly cron: string;
	/** The zone of its times; `null`: this Pi's. */
	readonly zone: string | null;
	readonly does: Does;
	readonly body: string;
	readonly to: "session" | "fresh";
	readonly model: ModelChoice | null;
	/** When it ends, a time of the reader's; empty: never. */
	readonly ends: string;
	/** Empty: the limit there always is. */
	readonly limit: string;
	readonly limitUnit: Unit;
	/** Where a new one goes; `null`: a session of its own. */
	readonly session: string | null;
};

const two = (n: number) => String(n).padStart(2, "0");
/** `at` as a field for a day and a time holds it. */
export function localOf(at: number): string {
	const day = new Date(at);
	return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}T${two(day.getHours())}:${two(day.getMinutes())}`;
}
/** `seconds` in the largest unit that holds them whole. */
function inUnit(seconds: number): { readonly count: string; readonly unit: Unit } {
	const unit = (["days", "hours", "minutes", "seconds"] as const).find((each) => seconds % UNITS[each] === 0)!;
	return { count: String(seconds / UNITS[unit]), unit };
}

export const blank = (now: number): Draft => ({
	...{ name: "", when: "days", at: localOf(Math.ceil((now + 1) / 3_600_000) * 3_600_000), count: "1", unit: "hours" },
	...{ days: [1, 2, 3, 4, 5], time: "08:00", cron: "0 8 * * 1-5", zone: null },
	...{ does: "prompt", body: "", to: "fresh", model: null },
	...{ ends: "", limit: "", limitUnit: "minutes", session: null },
});

export function draftOf(name: string, automation: Automation, now: number): Draft {
	const { trigger, action, expires, timeout } = automation;
	const limit = timeout === null ? undefined : inUnit(timeout);
	const draft: Draft = {
		...blank(now),
		name,
		when: trigger.kind,
		zone: "zone" in trigger ? trigger.zone : null,
		does: action.kind,
		body: bodyOf(action),
		to: action.kind === "prompt" ? action.to.kind : "session",
		model: action.kind === "prompt" && action.to.kind === "fresh" ? (action.to.model ?? null) : null,
		ends: expires === null ? "" : localOf(expires),
		...(limit === undefined ? {} : { limit: limit.count, limitUnit: limit.unit }),
	};
	if (trigger.kind === "event") return draft;
	if (trigger.kind === "once") return { ...draft, at: trigger.at };
	if (trigger.kind === "every") return { ...draft, ...inUnit(trigger.seconds) };
	const cron = parseCron(trigger.cron);
	if (typeof cron === "string") return { ...draft, cron: trigger.cron };
	const { minutes, hours, days, months, weekdays } = cron;
	const simple = minutes.length === 1 && hours.length === 1 && days.length === 31 && months.length === 12;
	return {
		...draft,
		cron: trigger.cron,
		...(simple ? { when: "days", days: weekdays, time: `${two(hours[0]!)}:${two(minutes[0]!)}` } : {}),
	};
}

export function triggerFrom({ when, at, count, unit, days, time, cron, zone }: Draft): TriggerGiven {
	const place = zone === null ? {} : { zone };
	switch (when) {
		case "once":
			return { kind: when, at, ...place };
		case "every":
			return { kind: when, seconds: Math.round(Number(count) * UNITS[unit]) };
		case "days":
			return { kind: when, days: days.map((day) => DAYS[day]!), time, ...place };
		case "cron":
			return { kind: when, cron, ...place };
		case "event":
			return { kind: when };
	}
}

const actionFrom = ({ does, body, to, model }: Draft): MakeGiven["action"] =>
	does === "shell"
		? { kind: does, command: body }
		: does === "code"
			? { kind: does, code: body }
			: { kind: does, prompt: body, to, ...(to === "fresh" && model !== null ? { model } : {}) };

const rest = ({ ends, limit, limitUnit, does, to }: Draft) => ({
	expires: ends === "" ? null : new Date(ends).getTime(),
	timeout: limit === "" || (does === "prompt" && to === "session") ? null : Number(limit) * UNITS[limitUnit],
});

export const madeFrom = (draft: Draft): MakeGiven => ({
	action: actionFrom(draft),
	trigger: triggerFrom(draft),
	...rest(draft),
});

/** What `draft` changes of what it began as; the name is not here, as it is the thing's. */
export function changeFrom(draft: Draft, first: Draft): ChangeGiven {
	const now = madeFrom(draft);
	const then = madeFrom(first);
	const keys = (["action", "trigger", "expires", "timeout"] as const).filter(
		(key) => JSON.stringify(now[key]) !== JSON.stringify(then[key]),
	);
	return Object.fromEntries(keys.map((key) => [key, now[key]]));
}

/** What a draft still lacks, before anyone asks the server. */
export const lacks = ({ name, body, days, when }: Draft): "name" | "body" | "days" | undefined =>
	when === "days" && days.length === 0
		? "days"
		: name.trim() === ""
			? "name"
			: body.trim() === ""
				? "body"
				: undefined;
