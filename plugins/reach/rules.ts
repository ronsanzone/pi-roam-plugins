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
 * The ways tried, first to last. Hark, whose server keeps what it gets, is for questions a press answers, and for
 * nothing else.
 */
export const orderOf = (ask: Ask): readonly (ProviderName | "push")[] =>
	ask === "approve" || ask === "yes_no" ? ["hark", "texts", "push"] : ["texts", "push"];

/** What came of a message that went out by none of the ways tried. */
export const worstOf = (outcomes: readonly Outcome[]): Outcome =>
	(["again", "refused"] as const).find((each) => outcomes.includes(each)) ?? "nowhere";

/** The word that an answer is coming: when it is due, and whether it went. */
export type OnIt = { readonly due: number; readonly sent: boolean };
/** Texts this close together get one; and one that couldn't go by then never does. */
const ON_IT_FOR = MINUTE;

/** The word owed once a text came at `last`: what there was, for one that came with others. */
export const onItAfter = (before: OnIt | undefined, last: number, wait: number): OnIt =>
	before === undefined || last - before.due > ON_IT_FOR ? { due: last + wait, sent: false } : before;

/** Whether it goes out at `now`: once, and not for an old text when its session starts on something else. */
export const isOnItDue = ({ due, sent }: OnIt, now: number): boolean => !sent && due <= now && now - due <= ON_IT_FOR;

/** `notice` after a try at `now`; a refusal that won't change is not tried again. */
export function triedAt(notice: Notice, outcome: Outcome, now: number): Notice {
	if (outcome === "nowhere") return { ...notice, state: "nowhere" };
	if (outcome === "sent") return { ...notice, state: "sent", sent: now };
	const wait = AGAIN[notice.tries];
	return outcome === "again" && wait !== undefined
		? { ...notice, tries: notice.tries + 1, due: now + wait }
		: { ...notice, state: "failed" };
}
