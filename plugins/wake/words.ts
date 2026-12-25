// A schedule and a moment in the reader's words, for the page (Intl alone: not every browser has Temporal).
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Routine } from "./contract.ts";
import { messages } from "./messages.ts";

type Locale = string | undefined;
type T = ReturnType<typeof useTexts>["t"];
const useTexts = () => useMessages(messages);

/** The texts, and times and schedules in the reader's language. */
export function useWords() {
	const { t, locale } = useTexts();
	return {
		t,
		moment: (at: number, zone?: string) => moment(at, locale, zone),
		schedule: (routine: Routine) => scheduleWords(routine, locale, t),
	};
}

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** `at` as a day and a time in `zone` (the reader's own when left out). */
const moment = (at: number, locale: Locale, zone?: string) =>
	new Intl.DateTimeFormat(locale, {
		weekday: "short",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		...(zone === undefined ? {} : { timeZone: zone }),
	}).format(at);

/** `HH:MM` as the reader writes times. */
const clock = (time: string, locale: Locale) =>
	new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
		new Date(`2024-01-01T${time}:00Z`),
	);

function daysOf(days: readonly string[], locale: Locale, t: T): string {
	const on = WEEK.filter((day) => days.includes(day));
	if (on.length === 7) return t("everyDay");
	if (on.join() === "mon,tue,wed,thu,fri") return t("weekdays");
	if (on.join() === "sat,sun") return t("weekends");
	// 1 January 2024 was a Monday.
	const name = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
	return new Intl.ListFormat(locale).format(on.map((day) => name.format(Date.UTC(2024, 0, 1 + WEEK.indexOf(day)))));
}

function scheduleWords({ schedule }: Routine, locale: Locale, t: T): string {
	switch (schedule.kind) {
		case "days":
			return t("onDays", daysOf(schedule.days, locale, t), clock(schedule.time, locale));
		case "every":
			return schedule.minutes % 60 === 0
				? t("everyHours", String(schedule.minutes / 60))
				: t("everyMinutes", String(schedule.minutes));
		case "once":
			return t("onceAt", moment(Date.parse(`${schedule.at}:00Z`), locale, "UTC"));
	}
}
