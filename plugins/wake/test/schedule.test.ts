/// <reference lib="esnext.temporal" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Schedule } from "../schedule.ts";
import { nextAfter, problemOf, stamp } from "../schedule.ts";

const LA = "America/Los_Angeles";
const at = (text: string) => Temporal.ZonedDateTime.from(text).epochMilliseconds;
const la = (text: string) => at(`${text}[${LA}]`);
const days = (time: string, ...on: Extract<Schedule, { kind: "days" }>["days"]): Schedule => ({
	kind: "days",
	days: on,
	time,
	zone: LA,
});
const WORK = ["mon", "tue", "wed", "thu", "fri"] as const;

describe("the next time", () => {
	it("is later today, else the next day it runs", () => {
		const weekdays = days("08:00", ...WORK);
		assert.equal(nextAfter(weekdays, la("2026-12-25T07:59")), la("2026-12-25T08:00"));
		// A Friday: over the weekend, and never the same moment again.
		assert.equal(nextAfter(weekdays, la("2026-12-25T08:00")), la("2026-12-28T08:00"));
	});
	it("is a week on for the one day it runs", () => {
		assert.equal(nextAfter(days("08:00", "fri"), la("2026-12-25T08:00")), la("2027-01-01T08:00"));
	});
	it("keeps the wall clock when the clocks change", () => {
		const daily = days("08:00", ...WORK, "sat", "sun");
		// 8 March 2026: 23 hours after the day before's; 1 November: 25.
		assert.equal(nextAfter(daily, la("2026-03-07T08:00"))! - la("2026-03-07T08:00"), 23 * 3_600_000);
		assert.equal(nextAfter(daily, la("2026-10-31T08:00"))! - la("2026-10-31T08:00"), 25 * 3_600_000);
	});
	it("runs a time the change skips an hour later, and one it repeats once", () => {
		const night = days("02:30", "sun");
		assert.equal(nextAfter(night, la("2026-03-07T12:00")), la("2026-03-08T03:30"));
		const twice = days("01:30", "sun");
		const first = at(`2026-11-01T01:30-07:00[${LA}]`);
		assert.equal(nextAfter(twice, la("2026-10-31T12:00")), first);
		assert.equal(nextAfter(twice, first), la("2026-11-08T01:30"));
	});
	it("is the zone's day, not the server's", () => {
		const tokyo: Schedule = { kind: "days", days: ["mon"], time: "08:00", zone: "Asia/Tokyo" };
		assert.equal(nextAfter(tokyo, la("2026-12-25T12:00")), at("2026-12-28T08:00[Asia/Tokyo]"));
	});
	it("comes once for a reminder, and again and again for an interval", () => {
		const once: Schedule = { kind: "once", at: "2026-12-26T17:00", zone: LA };
		assert.equal(nextAfter(once, la("2026-12-25T12:00")), la("2026-12-26T17:00"));
		assert.equal(nextAfter(once, la("2026-12-26T17:00")), null);
		assert.equal(nextAfter({ kind: "every", minutes: 30 }, 1_000), 1_801_000);
	});
});

it("refuses a zone or a day there is none of, and a reminder in the past", () => {
	const now = la("2026-12-25T12:00");
	assert.match(problemOf({ ...days("08:00", "mon"), zone: "Mars/Base" } as Schedule, now)!, /no time zone Mars/);
	assert.match(problemOf({ kind: "once", at: "2027-02-30T08:00", zone: LA }, now)!, /no day 2027-02-30/);
	assert.match(problemOf({ kind: "once", at: "2026-12-25T11:59", zone: LA }, now)!, /passed already/);
	assert.equal(problemOf({ kind: "once", at: "2026-12-25T12:01", zone: LA }, now), undefined);
});

it("says a moment in its zone", () => {
	assert.equal(stamp(la("2026-12-25T08:00"), LA), `Fri 2026-12-25 08:00 ${LA}`);
});
