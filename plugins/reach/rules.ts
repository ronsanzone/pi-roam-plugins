/// <reference lib="esnext.temporal" />
// When a notification goes out, pure.
import type { Ask, Notice, ProviderName, Quiet } from "./contract.ts";
import type { Outcome } from "./provider.ts";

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
 * The ways tried, first to last. A question goes where it can be answered; anything else stays off Hark, whose server
 * keeps it, as long as another way is there.
 */
export const orderOf = (ask: Ask): readonly (ProviderName | "push")[] =>
	ask === "none" ? ["texts", "push", "hark"] : ["hark", "texts", "push"];

/** What came of a message that went out by none of the ways tried. */
export const worstOf = (outcomes: readonly Outcome[]): Outcome =>
	(["again", "refused"] as const).find((each) => outcomes.includes(each)) ?? "nowhere";

/** `notice` after a try at `now`; a refusal that won't change is not tried again. */
export function triedAt(notice: Notice, outcome: Outcome, now: number): Notice {
	if (outcome === "nowhere") return { ...notice, state: "nowhere" };
	if (outcome === "sent") return { ...notice, state: "sent", sent: now };
	const wait = AGAIN[notice.tries];
	return outcome === "again" && wait !== undefined
		? { ...notice, tries: notice.tries + 1, due: now + wait }
		: { ...notice, state: "failed" };
}
