/// <reference lib="esnext.temporal" />
// When a notification goes out, pure.
import type { Notice, Quiet } from "./contract.ts";

const MINUTE = 60_000;
/** How long after each failed try the next one is; after the last it is given up on. */
const AGAIN = [1, 5, 30, 120].map((minutes) => minutes * MINUTE);
/** The most a session's agents send in an hour. */
export const HOURLY = 10;
export const HOUR = 60 * MINUTE;

/** When the quiet hours `now` lies in end; `now` itself outside them. */
export function awakeAt(now: number, { on, from, to, zone }: Quiet): number {
	if (!on || from === to) return now;
	const local = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone);
	const time = local.toPlainTime().toString({ smallestUnit: "minute" });
	const overnight = from > to;
	const inside = overnight ? time >= from || time < to : time >= from && time < to;
	if (!inside) return now;
	const day = local.toPlainDate().add({ days: overnight && time >= from ? 1 : 0 });
	return day.toZonedDateTime({ timeZone: zone, plainTime: Temporal.PlainTime.from(to) }).epochMilliseconds;
}

/** When a notification said at `now` is due. */
export const dueAt = (urgency: Notice["urgency"], now: number, quiet: Quiet): number =>
	urgency === "now" ? now : awakeAt(now, quiet);

/**
 * `notice` after a try at `now`, by each device's answer from its push service (0: not reached). One device is enough;
 * a refusal that won't change is not tried again.
 */
export function triedAt(notice: Notice, statuses: readonly number[], now: number): Notice {
	if (statuses.length === 0) return { ...notice, state: "nowhere" };
	if (statuses.some((status) => status >= 200 && status < 300)) return { ...notice, state: "sent", sent: now };
	const passing = statuses.some((status) => status === 0 || status === 429 || status >= 500);
	const wait = AGAIN[notice.tries];
	return passing && wait !== undefined
		? { ...notice, tries: notice.tries + 1, due: now + wait }
		: { ...notice, state: "failed" };
}
