// Cron expressions of five fields: minute, hour, day of the month, month, day of the week. Pure, and safe in a browser.

/** An expression read: its times of day in minutes, in order, and its days. */
export type Cron = {
	readonly times: readonly number[];
	readonly minutes: readonly number[];
	readonly hours: readonly number[];
	readonly days: readonly number[];
	readonly months: readonly number[];
	/** 0 is Sunday. */
	readonly weekdays: readonly number[];
	/** A day of the month and a day of the week both given: either will do, as cron has it. */
	readonly eitherDay: boolean;
	/** Its hours are any, or every so many: it goes on through an hour the clocks repeat. */
	readonly anyHour: boolean;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const FIELDS = [
	{ name: "minute", min: 0, max: 59, names: [] },
	{ name: "hour", min: 0, max: 23, names: [] },
	{ name: "day of the month", min: 1, max: 31, names: [] },
	{ name: "month", min: 1, max: 12, names: MONTHS },
	{ name: "day of the week", min: 0, max: 7, names: WEEKDAYS },
] as const;

function valuesOf(text: string, { min, max, names }: (typeof FIELDS)[number]): number[] | undefined {
	const atom = (raw: string): number => {
		const named = (names as readonly string[]).indexOf(raw.toLowerCase());
		return named >= 0 ? named + (min === 1 ? 1 : 0) : /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
	};
	const found = new Set<number>();
	for (const part of text.split(",")) {
		const [range = "", step, ...rest] = part.split("/");
		const every = step === undefined ? 1 : /^\d+$/.test(step) ? Number(step) : 0;
		const [first = "", last, ...more] = range.split("-");
		const from = range === "*" ? min : atom(first);
		const to = range === "*" ? max : last !== undefined ? atom(last) : step === undefined ? from : max;
		if (rest.length + more.length > 0 || every < 1 || !(from >= min && to <= max && from <= to)) return undefined;
		for (let value = from; value <= to; value += every) found.add(value);
	}
	return [...found].sort((a, b) => a - b);
}

/** `text` read, or what is wrong with it. */
export function parseCron(text: string): Cron | string {
	const parts = text.trim().split(/\s+/);
	if (parts.length !== FIELDS.length)
		return `cron needs five fields (minute, hour, day of the month, month, day of the week): ${text}`;
	const read: number[][] = [];
	for (const [index, field] of FIELDS.entries()) {
		const values = valuesOf(parts[index]!, field);
		if (values === undefined) return `cron has no such ${field.name}: ${parts[index]}`;
		read.push(values);
	}
	const [minutes, hours, days, months, week] = read as [number[], number[], number[], number[], number[]];
	return {
		times: hours.flatMap((hour) => minutes.map((minute) => hour * 60 + minute)),
		minutes,
		hours,
		days,
		months,
		weekdays: [...new Set(week.map((day) => day % 7))].sort((a, b) => a - b),
		anyHour: parts[1]!.startsWith("*"),
		eitherDay: !parts[2]!.startsWith("*") && !parts[4]!.startsWith("*"),
	};
}

/** Whether `cron` runs on `day` (its `dayOfWeek` 1 to 7, Monday first). */
export function dayRuns(
	{ days, months, weekdays, eitherDay }: Cron,
	day: { readonly day: number; readonly month: number; readonly dayOfWeek: number },
): boolean {
	if (!months.includes(day.month)) return false;
	const ofMonth = days.includes(day.day);
	const ofWeek = weekdays.includes(day.dayOfWeek % 7);
	return eitherDay ? ofMonth || ofWeek : ofMonth && ofWeek;
}
