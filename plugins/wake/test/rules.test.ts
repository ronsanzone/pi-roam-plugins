import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HISTORY, type Routine } from "../contract.ts";
import { byHand, dueAt, ended, endOf, type Facts, LATE, PATIENCE, SETTLE, wakeText } from "../rules.ts";

const NOW = Date.UTC(2026, 11, 25, 16);
const routine = (over: Partial<Routine> = {}): Routine => ({
	instruction: "Write the brief.",
	schedule: { kind: "days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], time: "16:00", zone: "UTC" },
	paused: false,
	next: NOW,
	running: null,
	history: [],
	...over,
});
const facts = (over: Partial<Facts> = {}): Facts => ({ run: "idle", busy: 0, answeredAt: 0, ...over });

describe("a due time", () => {
	it("starts one run and is counted on", () => {
		const after = dueAt(routine(), "a", NOW + 10);
		assert.equal(after.running?.state, "sending");
		assert.equal(after.running?.due, NOW);
		assert.equal(after.next, NOW + 24 * 3_600_000);
	});
	it("does nothing early, or while paused", () => {
		const early = routine({ next: NOW + 1 });
		assert.equal(dueAt(early, "a", NOW), early);
		const paused = routine({ paused: true });
		assert.equal(dueAt(paused, "a", NOW), paused);
	});
	it("runs once, late, after a while away, however many times passed", () => {
		const every = routine({ schedule: { kind: "every", minutes: 5 } });
		const after = dueAt(every, "a", NOW + LATE);
		assert.equal(after.running?.due, NOW);
		assert.deepEqual(after.history, []);
		assert.equal(after.next, NOW + LATE + 5 * 60_000);
	});
	it("is missed when it is too late, but a reminder is always given", () => {
		const late = NOW + LATE + 1;
		const missed = dueAt(routine(), "a", late);
		assert.equal(missed.running, null);
		assert.equal(missed.history[0]?.state, "missed");
		const reminder = routine({ schedule: { kind: "once", at: "2026-12-25T16:00", zone: "UTC" } });
		const given = dueAt(reminder, "a", late);
		assert.equal(given.running?.id, "a");
		assert.equal(given.next, null);
	});
	it("is skipped while the run before it is under way", () => {
		const after = dueAt(byHand(routine(), "first", NOW - 1), "a", NOW);
		assert.equal(after.running?.id, "first");
		assert.equal(after.history[0]?.state, "skipped");
	});
});

describe("a run", () => {
	const run = { ...byHand(routine(), "a", NOW).running!, state: "waiting" as const, sent: NOW + 1 };
	const later = NOW + 60_000;
	it("ends with an answer given after it began, once the session rests", () => {
		assert.equal(endOf(run, facts({ answeredAt: NOW - 1 }), later), undefined, "an older answer");
		assert.equal(endOf(run, facts({ answeredAt: NOW + 5, busy: 1, run: "busy" }), later), undefined, "at work");
		assert.equal(endOf(run, facts({ answeredAt: later - SETTLE + 1 }), later), undefined, "between two inputs");
		assert.equal(endOf(run, facts({ answeredAt: NOW + 5 }), later), "done");
	});
	it("ends as failed or stopped with its session, at rest a while after it was sent", () => {
		assert.equal(endOf(run, facts({ run: "failed" }), later), "failed");
		assert.equal(endOf(run, facts({ run: "stopped" }), later), "stopped");
		assert.equal(endOf(run, facts({ run: "failed" }), NOW + SETTLE), undefined, "maybe the failure before it");
		assert.equal(endOf({ ...run, sent: null }, facts({ run: "failed" }), later), undefined, "not sent yet");
	});
	it("is given up on after a while, also with its session archived", () => {
		assert.equal(endOf(run, undefined, NOW + PATIENCE), undefined);
		assert.equal(endOf(run, undefined, NOW + PATIENCE + 1), "unfinished");
	});
	it("goes to the history, which keeps the newest", () => {
		let now = routine();
		for (let n = 0; n < HISTORY + 3; n++) now = ended(byHand(now, String(n), NOW), "done", "ok", NOW);
		assert.equal(now.history.length, HISTORY);
		assert.equal(now.history[0]?.id, String(HISTORY + 2));
	});
});

it("tells the agent which routine, when it was due and how late it is", () => {
	const { running } = dueAt(routine(), "a", NOW + 12 * 60_000);
	const text = wakeText("Morning brief", routine(), running!);
	assert.match(text, /^Routine "Morning brief", due Fri 2026-12-25 16:00 UTC, 12 minutes late:\n\nWrite the brief\./);
});
