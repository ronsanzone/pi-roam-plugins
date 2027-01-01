// An automation in the reader's words, for the page (Intl alone: not every browser has Temporal).
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { Automation } from "./contract.ts";
import { parseCron } from "./cron.ts";
import { messages } from "./messages.ts";
import type { Trigger } from "./trigger.ts";

type Locale = string | undefined;
type T = Pick<ReturnType<typeof useTexts>, "t">["t"];
const useTexts = () => useMessages(messages);

/** The texts, and times and triggers in the reader's language. */
export function useWords() {
	const { t, locale } = useTexts();
	return {
		t,
		moment: (at: number, zone?: string) => moment(at, locale, zone),
		away: (at: number, now: number) => away(at - now, locale),
		ago: (at: number, now: number) => (now - at < 60_000 ? t("justNow") : away(at - now, locale)),
		lasted: (ms: number) => lasted(ms, locale),
		trigger: ({ trigger }: Pick<Automation, "trigger">) => triggerWords(trigger, locale, t),
	};
}
/** `text` as a sentence begins. */
export const begun = (text: string) => `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;

/** The time, again every `every` ms. */
export function useNow(every = 30_000): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), every);
		return () => clearInterval(timer);
	}, [every]);
	return now;
}

/** `at` as a day and a time in `zone` (the reader's own when left out), with its year when that isn't this one. */
const moment = (at: number, locale: Locale, zone?: string) =>
	new Intl.DateTimeFormat(locale, {
		weekday: "short",
		month: "short",
		day: "numeric",
		...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
		hour: "numeric",
		minute: "2-digit",
		...(zone === undefined ? {} : { timeZone: zone }),
	}).format(at);

const UNITS = [
	["day", 86_400_000],
	["hour", 3_600_000],
	["minute", 60_000],
	["second", 1_000],
] as const;
/** `ms` from now in the nearest unit: "in 3 hours", "2 days ago". */
export function away(ms: number, locale: Locale): string {
	// Half a unit early, as 59.6 minutes round to an hour.
	const [unit, size] = UNITS.find(([, each]) => Math.abs(ms) >= each * 0.99) ?? UNITS[3];
	return new Intl.RelativeTimeFormat(locale, { numeric: "always" }).format(Math.round(ms / size), unit);
}

/** How long something took: "0.4s", "12s", "3m 20s", "1h 5m". */
export function lasted(ms: number, locale: Locale): string {
	const part = (value: number, unit: "hour" | "minute" | "second") =>
		new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow", maximumFractionDigits: 1 }).format(
			value,
		);
	if (ms < 9_950) return part(Math.max(0.1, Math.round(ms / 100) / 10), "second");
	const seconds = Math.round(ms / 1000);
	if (seconds < 60) return part(seconds, "second");
	const [big, small, of] =
		seconds < 3_600
			? (["minute", "second", seconds] as const)
			: (["hour", "minute", Math.round(seconds / 60)] as const);
	return [part(Math.floor(of / 60), big), ...(of % 60 === 0 ? [] : [part(of % 60, small)])].join(" ");
}

/** A time of day as the reader writes it. */
const clock = (hour: number, minute: number, locale: Locale) =>
	new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(
		Date.UTC(2024, 0, 1, hour, minute),
	);

function daysOf(days: readonly number[], locale: Locale, t: T): string {
	if (days.length === 7) return t("everyDay");
	if (days.join() === "1,2,3,4,5") return t("weekdays");
	if (days.join() === "0,6") return t("weekends");
	// 7 January 2024 was a Sunday.
	const name = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
	return new Intl.ListFormat(locale).format(days.map((day) => name.format(Date.UTC(2024, 0, 7 + day))));
}

/** The step of `values` when they run from 0 in equal steps through `cycle`. */
function stepOf(values: readonly number[], cycle: number): number | undefined {
	const step = cycle / values.length;
	return values.every((value, n) => value === n * step) ? step : undefined;
}

export function every(seconds: number, t: T): string {
	if (seconds % 86_400 === 0) return t("everyDays", seconds / 86_400);
	if (seconds % 3_600 === 0) return t("everyHours", seconds / 3_600);
	return seconds % 60 === 0 ? t("everyMinutes", seconds / 60) : t("everySeconds", seconds);
}

/** `cron` in the reader's words where it has any, else as it is written. */
function cronWords(text: string, locale: Locale, t: T): string {
	const cron = parseCron(text);
	if (typeof cron === "string" || cron.months.length < 12) return text;
	const { minutes, hours, days, weekdays } = cron;
	const [minute = 0] = minutes;
	if (days.length < 31) {
		const once = days.length === 1 && weekdays.length === 7 && minutes.length === 1 && hours.length === 1;
		return once ? t("monthly", String(days[0]), clock(hours[0]!, minute, locale)) : text;
	}
	const hourly = stepOf(hours, 24);
	const steady = hourly !== undefined && hours.length > 2 && weekdays.length === 7;
	if (minutes.length === 1 && hours.length <= 4 && !steady) {
		const times = new Intl.ListFormat(locale).format(hours.map((hour) => clock(hour, minute, locale)));
		return t("onDays", daysOf(weekdays, locale, t), times);
	}
	if (weekdays.length < 7) return text;
	if (minutes.length === 1) return hourly === undefined || minute !== 0 ? text : every(hourly * 3_600, t);
	const step = stepOf(minutes, 60);
	return step === undefined || hourly !== 1 ? text : every(step * 60, t);
}

export function triggerWords(trigger: Trigger, locale: Locale, t: T): string {
	switch (trigger.kind) {
		case "event":
			return t("whenCalled");
		case "cron":
			return cronWords(trigger.cron, locale, t);
		case "every":
			return every(trigger.seconds, t);
		case "once":
			return t("onceAt", moment(Date.parse(`${trigger.at}:00Z`), locale, "UTC"));
	}
}
