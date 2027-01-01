/// <reference lib="esnext.temporal" />
// When an automation runs, pure: a trigger, its next time after a moment, and its words. Times of day are wall-clock
// time in a time zone, so 08:00 stays 08:00 when the clocks change: a time the change skips runs as much later as the
// gap is long, and one it repeats runs the first time only, unless the hour is any (`*/30 * * * *`). Server and worker code: not every browser has Temporal.
import { int, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { type Cron, dayRuns, parseCron } from "./cron.ts";

const Zone = str({ min: 1, max: 100 });
/** A wall-clock time as it is kept, to the minute. */
export const WALL = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$/;
const At = str({ pattern: WALL.source });
const CronText = str({ min: 9, max: 200 });

/** The shortest interval, in seconds: of an action without a model, and of one that starts an agent. */
export const EVERY_MIN = 15;
export const AGENT_EVERY_MIN = 60;
const EVERY_MAX = 31 * 24 * 60 * 60;
const Seconds = int({ min: EVERY_MIN, max: EVERY_MAX });

export const Trigger = union([
	obj({ kind: oneOf("once"), at: At, zone: Zone }),
	/** Every `seconds`, from when it was set. */
	obj({ kind: oneOf("every"), seconds: Seconds }),
	obj({ kind: oneOf("cron"), cron: CronText, zone: Zone }),
	/** Whenever its address is called (`address.ts`). */
	obj({ kind: oneOf("event") }),
]);
export type Trigger = Static<typeof Trigger>;

/** This server's time zone. */
export const serverZone = () => Temporal.Now.timeZoneId();
/** The zone a trigger's times are said in. */
export const zoneOf = (trigger: Trigger) => ("zone" in trigger ? trigger.zone : serverZone());

const local = (at: number, zone: string) => Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(zone);
const atOf = ({ at, zone }: Extract<Trigger, { kind: "once" }>) =>
	Temporal.PlainDateTime.from(at, { overflow: "reject" }).toZonedDateTime(zone).epochMilliseconds;

/** The trigger that runs once, `minutes` from `now`. */
export function inMinutes(minutes: number, now: number): Trigger {
	const zone = serverZone();
	const at = local(now + minutes * 60_000, zone).round({ smallestUnit: "minute", roundingMode: "ceil" });
	return { kind: "once", at: at.toPlainDateTime().toString({ smallestUnit: "minute" }), zone };
}

/** Why `trigger` can't be kept; `undefined`: it can. */
export function problemOf(trigger: Trigger, now: number): string | undefined {
	if (trigger.kind === "event") return undefined;
	if (trigger.kind === "every") {
		if (trigger.seconds < EVERY_MIN) return `an interval is ${EVERY_MIN} seconds or more`;
		return trigger.seconds > EVERY_MAX ? "an interval is 31 days or less: use days or cron" : undefined;
	}
	try {
		local(now, trigger.zone);
	} catch {
		return `there is no time zone ${trigger.zone}: give one such as America/Los_Angeles`;
	}
	if (trigger.kind === "cron") {
		const cron = parseCron(trigger.cron);
		if (typeof cron === "string") return cron;
		return nextAfter(trigger, now) === null ? `cron never runs: ${trigger.cron}` : undefined;
	}
	try {
		if (atOf(trigger) <= now) return `${trigger.at} in ${trigger.zone} has passed already`;
	} catch {
		return `there is no day ${trigger.at}`;
	}
	return undefined;
}

/** The first time `trigger` is due after `after`, an interval counted on from `phase`; `null`: never again. */
export function nextAfter(trigger: Trigger, after: number, phase = after): number | null {
	switch (trigger.kind) {
		case "event":
			return null;
		case "every": {
			const every = trigger.seconds * 1000;
			return phase + (Math.floor((after - phase) / every) + 1) * every;
		}
		case "once": {
			const at = atOf(trigger);
			return at > after ? at : null;
		}
		case "cron": {
			const cron = parseCron(trigger.cron);
			return typeof cron === "string" ? null : nextCron(cron, trigger.zone, after);
		}
	}
}

/**
 * How many times `trigger` is due from its due time `due` to `last`. A cron's are counted by the day, as stepping through
 * a week of minutes takes seconds: where the clocks change among them it may be a few off.
 */
export function timesIn(trigger: Trigger, due: number, last: number): number {
	if (trigger.kind === "every") return Math.floor((last - due) / (trigger.seconds * 1000)) + 1;
	const cron = trigger.kind === "cron" ? parseCron(trigger.cron) : "";
	if (typeof cron === "string") return 1;
	const first = local(due, zoneOf(trigger));
	const end = local(last, zoneOf(trigger));
	const days = first.toPlainDate().until(end.toPlainDate()).days;
	let times = 0;
	for (let n = 0; n <= days; n++) {
		if (!dayRuns(cron, first.toPlainDate().add({ days: n }))) continue;
		const from = n === 0 ? first.hour * 60 + first.minute : 0;
		const to = n === days ? end.hour * 60 + end.minute : 24 * 60;
		times += cron.times.filter((minute) => minute >= from && minute <= to).length;
	}
	return Math.max(1, times);
}

/** Days looked ahead: over eight years, the longest a 29 February can be away. */
const DAYS_AHEAD = 8 * 366 + 1;
/** No change of the clocks moves a time by more minutes than this. */
const SHIFT = 180;

function nextCron(cron: Cron, zone: string, after: number): number | null {
	const now = local(after, zone);
	const from = now.hour * 60 + now.minute - SHIFT;
	const passes = cron.anyHour ? (["compatible", "later"] as const) : (["compatible"] as const);
	for (let ahead = 0; ahead <= DAYS_AHEAD; ahead++) {
		const day = now.toPlainDate().add({ days: ahead });
		if (!dayRuns(cron, day)) continue;
		let best: { readonly at: number; readonly minute: number } | undefined;
		for (const minute of cron.times) {
			if (ahead === 0 && minute < from) continue;
			if (best !== undefined && minute > best.minute + SHIFT) break;
			const wall = day.toPlainDateTime(new Temporal.PlainTime(Math.floor(minute / 60), minute % 60));
			for (const disambiguation of passes) {
				const at = wall.toZonedDateTime(zone, { disambiguation }).epochMilliseconds;
				if (at > after && (best === undefined || at < best.at)) best = { at, minute };
			}
		}
		if (best !== undefined) return best.at;
	}
	return null;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
/** `at` as a date and time in `zone`, for the agent: `Fri 2026-12-25 08:00 America/Los_Angeles`. */
export function stamp(at: number, zone: string): string {
	const there = local(at, zone);
	const time = there.toPlainTime().toString({ smallestUnit: "minute" });
	return `${DAY_NAMES[there.dayOfWeek - 1]} ${there.toPlainDate().toString()} ${time} ${zone}`;
}
