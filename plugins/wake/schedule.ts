/// <reference lib="esnext.temporal" />
// When a routine runs, pure: a schedule, its next time after a moment, and its words. A schedule names wall-clock time in
// a time zone, so 08:00 stays 08:00 when the clocks change: a time the change skips runs as much later as the gap is
// long, and one it repeats runs the first time only. Server and worker code only: not every browser has Temporal.
import { arr, int, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const Time = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });
const Zone = str({ min: 1, max: 100 });

/** The shortest time between two runs of an interval, and the longest, in minutes. */
export const EVERY_MIN = 5;
export const EVERY_MAX = 7 * 24 * 60;

export const Schedule = union([
	/** At `time` on each of `days`. */
	obj({ kind: oneOf("days"), days: arr(oneOf(...DAYS), { min: 1, max: 7 }), time: Time, zone: Zone }),
	/** Every `minutes`, from when it was set. */
	obj({ kind: oneOf("every"), minutes: int({ min: EVERY_MIN, max: EVERY_MAX }) }),
	/** Once, at the wall-clock time `at`. */
	obj({
		kind: oneOf("once"),
		at: str({ pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$" }),
		zone: Zone,
	}),
]);
export type Schedule = Static<typeof Schedule>;

/** Why `schedule` can't be kept; `undefined`: it can. */
export function problemOf(schedule: Schedule, now: number): string | undefined {
	if (schedule.kind === "every") return undefined;
	try {
		Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(schedule.zone);
	} catch {
		return `there is no time zone ${schedule.zone}: give one such as America/Los_Angeles`;
	}
	if (schedule.kind === "days") return undefined;
	try {
		if (atOf(schedule) <= now) return `${schedule.at} in ${schedule.zone} has passed already`;
	} catch {
		return `there is no day ${schedule.at}`;
	}
	return undefined;
}

const atOf = ({ at, zone }: Extract<Schedule, { kind: "once" }>) =>
	Temporal.PlainDateTime.from(at, { overflow: "reject" }).toZonedDateTime(zone).epochMilliseconds;

/** The first time `schedule` is due after `after`; `null`: never again. */
export function nextAfter(schedule: Schedule, after: number): number | null {
	switch (schedule.kind) {
		case "every":
			return after + schedule.minutes * 60_000;
		case "once": {
			const at = atOf(schedule);
			return at > after ? at : null;
		}
		case "days": {
			const today = Temporal.Instant.fromEpochMilliseconds(after).toZonedDateTimeISO(schedule.zone).toPlainDate();
			// Eight days: today's time may have passed, on the only day of the week it runs.
			for (let ahead = 0; ahead <= 7; ahead++) {
				const day = today.add({ days: ahead });
				if (!schedule.days.includes(DAYS[day.dayOfWeek - 1]!)) continue;
				const at = day.toZonedDateTime({
					timeZone: schedule.zone,
					plainTime: Temporal.PlainTime.from(schedule.time),
				}).epochMilliseconds;
				if (at > after) return at;
			}
			return null;
		}
	}
}

/** The days in the week's order, each once. */
export const inOrder = (days: readonly (typeof DAYS)[number][]) => DAYS.filter((day) => days.includes(day));

/** `at` as a date and time in `zone`, for the agent: `Fri 2026-12-25 08:00 America/Los_Angeles`. */
export function stamp(at: number, zone: string): string {
	const local = Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(zone);
	const day = DAYS[local.dayOfWeek - 1]!;
	const time = local.toPlainTime().toString({ smallestUnit: "minute" });
	return `${day[0]!.toUpperCase()}${day.slice(1)} ${local.toPlainDate().toString()} ${time} ${zone}`;
}

/** This server's time zone. */
export const serverZone = () => Temporal.Now.timeZoneId();
/** The zone a schedule's times are said in. */
export const zoneOf = (schedule: Schedule) => (schedule.kind === "every" ? serverZone() : schedule.zone);
