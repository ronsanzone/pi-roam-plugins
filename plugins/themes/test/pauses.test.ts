// The rule for a pause (`pauses.ts`): who makes a mark and who doesn't, and that history coming in pieces takes none back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pausesOf, type Seen } from "../pauses.ts";

const at = (day: number, clock: string) => Date.parse(`2026-10-${String(day).padStart(2, "0")}T${clock}:00Z`);
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const START: Seen = { key: "edge", edge: "start" };
const MORE: Seen = { key: "edge", edge: "more" };
const me = (key: string, day: number, clock: string): Seen => ({ key, at: at(day, clock), person: true });
const pi = (key: string, day: number, clock: string): Seen => ({ key, at: at(day, clock), person: false });
const kinds = (rows: readonly Seen[]) =>
	Object.fromEntries([...pausesOf(rows, dayOf).pauses].map(([key, { kind }]) => [key, kind]));

test("short pauses leave no mark, an hour does", () => {
	assert.deepEqual(
		kinds([
			START,
			me("a", 11, "09:00"),
			pi("b", 11, "09:01"),
			me("c", 11, "09:50"),
			pi("d", 11, "09:52"),
			me("e", 11, "10:49"),
		]),
		{},
	);
	assert.deepEqual(kinds([START, me("a", 11, "09:00"), pi("b", 11, "09:01"), me("c", 11, "10:00")]), { c: "pause" });
});
test("agents that report meanwhile neither hide the pause nor make marks of their own", () => {
	assert.deepEqual(
		kinds([START, me("a", 11, "09:00"), pi("b", 11, "11:00"), pi("c", 11, "13:30"), me("d", 11, "13:40")]),
		{ d: "pause" },
	);
});
test("a night of reports: the day once, then the return", () => {
	assert.deepEqual(
		kinds([
			START,
			me("a", 11, "22:00"),
			pi("b", 12, "01:00"),
			pi("c", 12, "03:00"),
			pi("d", 12, "07:50"),
			me("e", 12, "08:00"),
		]),
		{ b: "day", e: "pause" },
	);
	// Reports all through midnight, no silent hour: the day is said when the person is back.
	assert.deepEqual(
		kinds([
			START,
			me("a", 11, "23:00"),
			pi("b", 11, "23:40"),
			pi("c", 12, "00:20"),
			pi("d", 12, "01:00"),
			me("e", 12, "08:00"),
		]),
		{ e: "day" },
	);
});
test("past midnight is one sitting; the next mark says the new day", () => {
	assert.deepEqual(
		kinds([START, me("a", 11, "23:50"), pi("b", 11, "23:51"), me("c", 12, "00:10"), me("d", 12, "02:00")]),
		{ d: "day" },
	);
});
test("a chat only agents write in has its days, one mark each", () => {
	assert.deepEqual(
		kinds([START, pi("a", 11, "06:00"), pi("b", 12, "06:00"), pi("c", 12, "09:00"), pi("d", 13, "06:00")]),
		{ b: "day", d: "day" },
	);
});
test("the start is no pause; it says when the conversation began", () => {
	assert.equal(pausesOf([START, me("a", 11, "09:00")], dayOf).began, at(11, "09:00"));
	assert.equal(pausesOf([MORE, me("a", 11, "09:00")], dayOf).began, undefined);
});
test("history in pieces: nothing drawn is taken back when older rows come", () => {
	const all: Seen[] = [
		START,
		me("a", 9, "09:00"),
		pi("b", 9, "09:05"),
		pi("c", 9, "13:00"),
		me("d", 9, "13:10"),
		pi("e", 10, "07:00"),
		me("f", 10, "07:20"),
		pi("g", 10, "07:21"),
		me("h", 10, "12:00"),
		pi("i", 11, "00:30"),
		me("j", 11, "00:40"),
		pi("k", 11, "09:00"),
		me("l", 11, "09:30"),
	];
	const whole = pausesOf(all, dayOf).pauses;
	for (let from = 2; from < all.length; from++) {
		const some = pausesOf([MORE, ...all.slice(from)], dayOf).pauses;
		// Each mark a piece draws is one the whole has; the first may say the day where the whole says only the time.
		for (const key of some.keys()) assert.ok(whole.has(key), `${key}, from ${from}`);
		// And only the first person's words below the edge may still miss theirs.
		const missing = all
			.slice(from)
			.filter(({ key }) => whole.has(key) && !some.has(key))
			.map(({ key }) => key);
		const people = all.slice(from).filter((row) => "person" in row && row.person);
		for (const key of missing)
			assert.ok(key === all[from]!.key || key === people[0]?.key, `${key} missing, from ${from}`);
	}
});
