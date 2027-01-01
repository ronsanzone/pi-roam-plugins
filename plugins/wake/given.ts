// What people and agents give for an automation, read into what is kept, or told in words what is wrong. Pure.
import type { Action, ActionGiven, TriggerGiven } from "./contract.ts";
import { inMinutes, serverZone, type Trigger, WALL } from "./trigger.ts";

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const UNITS = { second: 1, minute: 60, hour: 3_600, day: 86_400 } as const;

/** The seconds an interval or a wait gives in any of its units; `undefined`: none given. */
const secondsOf = ({ seconds, minutes, hours }: TriggerGiven): number | undefined =>
	seconds === undefined && minutes === undefined && hours === undefined
		? undefined
		: Math.round((seconds ?? 0) + (minutes ?? 0) * UNITS.minute + (hours ?? 0) * UNITS.hour);

/** `text` as the wall-clock time kept, to the minute; `undefined`: it is none. */
export function wallOf(text: string): string | undefined {
	const [, day, time] = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(text.trim()) ?? [];
	const at = `${day}T${time}`;
	return day !== undefined && WALL.test(at) ? at : undefined;
}
const notWall = (text: string) =>
	/(Z|[+-]\d{2}:?\d{2})$/i.test(text.trim())
		? `${text} has an offset: give the wall-clock time, such as 2027-01-31T17:00, and a zone`
		: `${text} is no time: give one such as 2027-01-31T17:00`;

/** `given` as a trigger counted from `now`, or what is wrong with it. */
export function triggerOf(given: TriggerGiven, now: number): Trigger | string {
	const zone = given.zone ?? serverZone();
	const seconds = secondsOf(given);
	switch (given.kind) {
		case "event":
			return { kind: "event" };
		case "in":
			if (seconds === undefined || seconds < 60)
				return 'in needs a time of a minute or more: { kind: "in", minutes: 20 }';
			return inMinutes(Math.round(seconds / 60), now);
		case "every":
			if (seconds === undefined) return 'every needs seconds, minutes or hours: { kind: "every", minutes: 30 }';
			return { kind: "every", seconds };
		case "once": {
			if (given.at === undefined) return 'once needs a time: { kind: "once", at: "2027-01-31T17:00" }';
			const at = wallOf(given.at);
			return at === undefined ? notWall(given.at) : { kind: "once", at, zone };
		}
		case "days": {
			const [, hour, minute] = /^(\d{1,2}):(\d{2})$/.exec(given.time ?? "") ?? [];
			if (hour === undefined || Number(hour) > 23 || Number(minute) > 59)
				return 'days needs a time of day: { kind: "days", days: ["mon", "fri"], time: "08:00" }';
			const days = (given.days ?? DAYS).map((day) => DAYS.indexOf(day.slice(0, 3).toLowerCase()));
			if (days.includes(-1))
				return `there is no day ${given.days?.[days.indexOf(-1)]}: mon, tue, wed, thu, fri, sat or sun`;
			if (days.length === 0) return "choose at least one day";
			const on = [...new Set(days)].sort((a, b) => a - b);
			return {
				kind: "cron",
				cron: `${Number(minute)} ${Number(hour)} * * ${on.length === 7 ? "*" : on.join(",")}`,
				zone,
			};
		}
		case "cron":
			if (given.cron === undefined) return 'cron needs an expression: { kind: "cron", cron: "0 8 * * 1-5" }';
			return { kind: "cron", cron: given.cron.trim().split(/\s+/).join(" "), zone };
	}
}

/** `given` as an action, or what is wrong with it. */
export function actionOf(given: ActionGiven): Action | string {
	const { kind, prompt, command, code, to, model } = given;
	const text = kind === "prompt" ? prompt : kind === "shell" ? command : code;
	const field = kind === "shell" ? "command" : kind;
	if (text === undefined || text.trim() === "") return `an action of kind ${kind} needs its ${field}`;
	if (kind !== "prompt" && (to !== undefined || model !== undefined))
		return `to and model belong to a prompt; ${kind === "code" ? "code gives them with what it sends" : "a command has none"}`;
	if (kind === "shell") return { kind, command: text };
	if (kind === "code") return { kind, code: text };
	if (to !== "fresh")
		return model == null
			? { kind, prompt: text, to: { kind: "session" } }
			: 'only a new agent has a model of its own: add to: "fresh"';
	return { kind, prompt: text, to: { kind: "fresh", ...(model == null ? {} : { model }) } };
}
