// What a due date says, and the order reminders stand in. A due is text as `contract.ts` has it, so it sorts as it is.
import type { Reminder } from "./contract.ts";

const two = (n: number) => String(n).padStart(2, "0");
export const dayOf = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
export const minuteOf = (at: Date) => `${dayOf(at)}T${two(at.getHours())}:${two(at.getMinutes())}`;

/** A day alone is over when the day is. */
export const isLate = (due: string, now: Date) => (due.includes("T") ? due < minuteOf(now) : due < dayOf(now));

/** The first due first, then those without a date as Reminders has them. */
export const inOrder = (a: Reminder, b: Reminder) =>
	a.due === b.due ? 0 : a.due === null ? 1 : b.due === null ? -1 : a.due < b.due ? -1 : 1;

/** Which day it is from now: -1 yesterday, 0 today, 1 tomorrow; other days `undefined`. */
export function nearDay(due: string, now: Date): -1 | 0 | 1 | undefined {
	return ([-1, 0, 1] as const).find(
		(away) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + away)) === due.slice(0, 10),
	);
}

export const momentOf = (due: string) => new Date(due.includes("T") ? due : `${due}T00:00`);

/** For an agent to say back: the weekday shows a date it got wrong. */
export const inFull = (due: string) =>
	momentOf(due).toLocaleString("en-GB", {
		weekday: "long",
		day: "numeric",
		month: "long",
		year: "numeric",
		...(due.includes("T") ? { hour: "2-digit", minute: "2-digit" } : {}),
	});
