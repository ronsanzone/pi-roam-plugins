/// <reference lib="esnext.temporal" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextAfter, problemOf, stamp, type Trigger } from "../trigger.ts";

const LA = "America/Los_Angeles";
const at = (text: string) => Temporal.ZonedDateTime.from(text).epochMilliseconds;
const la = (text: string) => at(`${text}[${LA}]`);
const cron = (text: string, zone = LA): Trigger => ({ kind: "cron", cron: text, zone });
const said = (time: number | null) => (time === null ? null : stamp(time, LA).replace(` ${LA}`, ""));
/** The next `n` times of `trigger` after `from`. */
function times(trigger: Trigger, from: string, n: number): (string | null)[] {
	const found = [];
	for (let now: number | null = la(from); found.length < n && now !== null; ) {
		now = nextAfter(trigger, now);
		found.push(said(now));
	}
	return found;
}

describe("cron", () => {
	it("reads lists, ranges, steps and names", () => {
		assert.deepEqual(times(cron("0 8 * * mon-fri"), "2026-12-25T08:00", 2), [
			"Mon 2026-12-28 08:00",
			"Tue 2026-12-29 08:00",
		]);
		assert.deepEqual(times(cron("*/20 9,17 * * *"), "2026-12-25T09:30", 3), [
			"Fri 2026-12-25 09:40",
			"Fri 2026-12-25 17:00",
			"Fri 2026-12-25 17:20",
		]);
		assert.deepEqual(times(cron("30 6 1 jan,JUL *"), "2026-12-25T00:00", 2), [
			"Fri 2027-01-01 06:30",
			"Thu 2027-07-01 06:30",
		]);
		assert.deepEqual(times(cron("0 0 29 2 *"), "2026-12-25T00:00", 1), ["Tue 2028-02-29 00:00"]);
		assert.deepEqual(times(cron("0 0 * * 7"), "2026-12-25T00:00", 1), ["Sun 2026-12-27 00:00"]);
	});
	it("takes either of a day of the month and a day of the week, as cron does", () => {
		assert.deepEqual(times(cron("0 0 13 * fri"), "2027-01-07T00:00", 3), [
			"Fri 2027-01-08 00:00",
			"Wed 2027-01-13 00:00",
			"Fri 2027-01-15 00:00",
		]);
	});
	it("runs a time the clocks skip later, and one they repeat once", () => {
		assert.deepEqual(times(cron("30 2 * * *"), "2027-03-13T12:00", 2), [
			"Sun 2027-03-14 03:30",
			"Mon 2027-03-15 02:30",
		]);
		assert.deepEqual(times(cron("30 1 * * *"), "2026-10-31T12:00", 2), [
			"Sun 2026-11-01 01:30",
			"Mon 2026-11-02 01:30",
		]);
		assert.deepEqual(times(cron("*/30 * * * *"), "2027-03-14T01:00", 3), [
			"Sun 2027-03-14 01:30",
			"Sun 2027-03-14 03:00",
			"Sun 2027-03-14 03:30",
		]);
	});
	it("goes on through the hour the clocks repeat where any hour will do", () => {
		const from = at("2026-11-01T00:45-07:00[America/Los_Angeles]");
		const found = [];
		for (let now = from; found.length < 5; found.push((now - from) / 60_000))
			now = nextAfter(cron("*/30 * * * *"), now)!;
		assert.deepEqual(found, [15, 45, 75, 105, 135]);
	});
	it("says what is wrong", () => {
		const problem = (text: string, zone?: string) => problemOf(cron(text, zone), 0);
		assert.match(problem("0 8 * *")!, /five fields/);
		assert.match(problem("61 8 * * *")!, /no such minute: 61/);
		assert.match(problem("0 8 * * 1-")!, /no such day of the week/);
		assert.match(problem("*/0 8 * * *")!, /no such minute/);
		assert.match(problem("0 0 30 2 *")!, /never runs/);
		assert.match(problem("0 0 * * *", "Mars/Olympus")!, /no time zone/);
	});
});

it("counts an interval on from its last time, past the ones it missed", () => {
	assert.equal(nextAfter({ kind: "every", seconds: 60 }, 200_000, 10_000), 250_000);
	assert.equal(nextAfter({ kind: "every", seconds: 60 }, 10_000, 10_000), 70_000);
});

it("comes once for a reminder, and refuses one in the past or on no day", () => {
	const once = (text: string): Trigger => ({ kind: "once", at: text, zone: LA });
	assert.deepEqual(times(once("2026-12-25T17:00"), "2026-12-25T16:00", 2), ["Fri 2026-12-25 17:00", null]);
	assert.match(problemOf(once("2026-12-25T17:00"), la("2026-12-25T17:00"))!, /passed already/);
	assert.match(problemOf(once("2027-02-30T17:00"), 0)!, /no day/);
});
