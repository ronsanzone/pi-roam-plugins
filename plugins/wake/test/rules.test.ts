import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Automation, HISTORY } from "../contract.ts";
import {
	byHand,
	dueAt,
	FAILURES_MAX,
	LATE,
	made,
	type Outcome,
	resultOf,
	resumed,
	settled,
	wakeText,
} from "../rules.ts";
import { printed } from "../runner.ts";

const NOW = Date.UTC(2026, 11, 25, 16);
const DAILY = { kind: "cron", cron: "0 16 * * *", zone: "UTC" } as const;
const PROMPT = { kind: "prompt", prompt: "Write the brief.", to: { kind: "session" } } as const;
const automation = (over: Partial<Automation> = {}): Automation => ({
	...made({ action: PROMPT, trigger: DAILY, expires: null, timeout: null, state: null }, NOW - 1),
	...over,
});
const outcome = (over: Partial<Outcome> = {}): Outcome => ({ state: "done", said: "ok", conversation: null, ...over });

describe("a due time", () => {
	it("starts one run and is counted on", () => {
		const after = dueAt(automation(), "a", NOW + 10);
		assert.deepEqual([after.running?.due, after.next], [NOW, NOW + 24 * 3_600_000]);
	});
	it("does nothing early, or while paused", () => {
		for (const still of [automation({ next: NOW + 1 }), automation({ paused: true })])
			assert.equal(dueAt(still, "a", NOW), still);
	});
	it("runs once, late, after a while away, and is missed when that is too late; a reminder is always given", () => {
		const every = automation({ trigger: { kind: "every", seconds: 300 } });
		assert.deepEqual([dueAt(every, "a", NOW + LATE).running?.due, dueAt(every, "a", NOW + LATE).history], [NOW, []]);
		assert.equal(dueAt(every, "a", NOW + LATE + 1).history[0]?.state, "missed");
		const once = automation({ trigger: { kind: "once", at: "2026-12-25T16:00", zone: "UTC" } });
		assert.equal(dueAt(once, "a", NOW + LATE + 1).running?.id, "a");
	});
	it("is skipped while the run before it is under way", () => {
		const after = dueAt(byHand(automation(), "first", NOW - 1), "a", NOW);
		assert.deepEqual([after.running?.id, after.history[0]?.state], ["first", "skipped"]);
	});
	it("is the last one before it expires", () => {
		assert.equal(dueAt(automation({ expires: NOW + 3_600_000 }), "a", NOW).next, null);
	});
});

describe("a run's end", () => {
	const running = () => byHand(automation({ state: 1 }), "a", NOW);
	it("keeps the newest runs, and the state of one that gave none", () => {
		let now = automation({ state: 1 });
		for (let n = 0; n < HISTORY + 3; n++) now = settled(byHand(now, String(n), NOW), outcome({ result: {} }), NOW);
		assert.deepEqual([now.history.length, now.history[0]?.id, now.runs, now.state], [HISTORY, "22", 23, 1]);
	});
	it("goes on with the prompt code handed on, its state kept in the same write", () => {
		const send = { prompt: "Look.", to: { kind: "session" } } as const;
		const half = settled(running(), outcome({ said: "log", result: { state: 2, send } }), NOW);
		assert.deepEqual([half.state, half.running?.send, half.history], [2, send, []]);
		const whole = settled(half, outcome({ said: "" }), NOW);
		assert.deepEqual([whole.running, whole.history[0]?.said, whole.runs], [null, "log", 1]);
	});
	it("pauses after failures in a row alone, until it is put on again", () => {
		let now = automation();
		for (let n = 1; n < FAILURES_MAX; n++) now = settled(byHand(now, "x", NOW), outcome({ state: "failed" }), NOW);
		assert.equal(settled(byHand(now, "x", NOW), outcome(), NOW).failures, 0);
		now = settled(byHand(now, "x", NOW), outcome({ state: "failed" }), NOW);
		assert.deepEqual([now.paused, now.next], [true, null]);
		const again = resumed({ ...now, paused: false }, NOW);
		assert.deepEqual([again.why, again.failures, again.next], ["", 0, NOW + 24 * 3_600_000]);
	});
});

it("gives a reminder late that was paused past its time, but not twice", () => {
	const trigger = { kind: "once", at: "2026-12-25T15:00", zone: "UTC" } as const;
	assert.equal(resumed(automation({ trigger }), NOW).next, NOW - 3_600_000);
	assert.equal(resumed(automation({ trigger, runs: 1 }), NOW).next, null);
});

it("takes from code only what it knows", () => {
	assert.deepEqual(resultOf(null), {});
	assert.deepEqual(resultOf({ state: null, done: false }), { state: null, done: false });
	assert.deepEqual(resultOf({ send: { prompt: "x" } }), { send: { prompt: "x", to: { kind: "session" } } });
	for (const wrong of [3, { stat: 1 }, { done: "yes" }, { send: "x" }, { send: { prompt: "x", to: "me" } }])
		assert.equal(typeof resultOf(wrong as never), "string", JSON.stringify(wrong));
});

it("finds what code returned among what it printed, whatever that looks like", () => {
	const line = '{"automation-result":{"state":"a\\nb"}}';
	const output = `==> text 1/2 <==\n{"automation-result":"mine"}\n==> text 2/2 <==\n${line}\n<console_output>\nhello\n</console_output>`;
	assert.deepEqual(printed(output), { line, said: '{"automation-result":"mine"}\nhello' });
});

it("tells the agent which automation, when it was due and how late it is", () => {
	const { running } = dueAt(automation(), "a", NOW + 12 * 60_000);
	const text = wakeText("Morning brief", PROMPT, DAILY, running!);
	assert.match(
		text,
		/^Automation "Morning brief", due Fri 2026-12-25 16:00 UTC, 12 minutes late:\n\nWrite the brief\./,
	);
});
