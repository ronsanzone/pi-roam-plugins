import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Automation, HISTORY } from "../contract.ts";
import {
	byHand,
	called,
	cutOff,
	dueAt,
	FAILURES_MAX,
	GRACE,
	isDone,
	isFailing,
	LATE,
	LIMIT,
	made,
	needsSomeone,
	type Outcome,
	resultOf,
	resumed,
	settled,
	untilNext,
	wakeText,
	withEvent,
} from "../rules.ts";
import { printed } from "../runner.ts";
import { nextAfter } from "../trigger.ts";

const NOW = Date.UTC(2026, 11, 25, 16);
const DAILY = { kind: "cron", cron: "0 16 * * *", zone: "UTC" } as const;
const PROMPT = { kind: "prompt", prompt: "Write the brief.", to: { kind: "session" } } as const;
const automation = (over: Partial<Automation> = {}): Automation => ({
	...made({ action: PROMPT, trigger: DAILY, expires: null, timeout: null, state: null }, NOW - 1),
	...over,
});
const outcome = (over: Partial<Outcome> = {}): Outcome => ({ state: "done", said: "ok", ...over });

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
		assert.equal(dueAt(every, "a", NOW + LATE).running?.due, NOW);
		const missed = dueAt(every, "a", NOW + LATE + 1);
		assert.deepEqual([missed.running, missed.missed], [null, 49], "each of them counts");
		const next = dueAt(missed, "b", missed.next!);
		assert.deepEqual([next.running?.missed, next.missed], [49, 0], "told with the run after it");
		const days = 24 * 3_600_000;
		assert.equal(dueAt(automation(), "a", NOW + 3 * days - 1).missed, 3);
		assert.equal(dueAt(automation({ expires: NOW + days }), "a", NOW + 3 * days).missed, 2, "none after its end");
		const often = { kind: "cron", cron: "*/20 9-16 * * mon-fri", zone: "UTC" } as const;
		let steps = 0;
		for (let at: number | null = NOW; at! <= NOW + 9 * days; at = nextAfter(often, at!)) steps++;
		assert.equal(dueAt(automation({ trigger: often }), "a", NOW + 9 * days).missed, steps, "as stepping counts them");
		const once = automation({ trigger: { kind: "once", at: "2026-12-25T16:00", zone: "UTC" } });
		assert.equal(dueAt(once, "a", NOW + LATE + 1).running?.id, "a");
	});
	it("is counted while a run is under way, and pushes no past run away", () => {
		let now = settled(byHand(automation({ trigger: { kind: "every", seconds: 15 } }), "old", NOW), outcome(), NOW);
		now = byHand(now, "slow", NOW);
		for (let n = 1; n <= 24; n++) now = dueAt({ ...now, next: NOW + n }, `due${n}`, NOW + n);
		now = settled(now, outcome({ state: "failed" }), NOW + 60_000);
		assert.deepEqual(
			now.history.map(({ id, skipped }) => [id, skipped]),
			[
				["slow", 24],
				["old", 0],
			],
		);
		assert.ok(isFailing(now));
	});
	it("is the last one before it expires", () => {
		assert.equal(dueAt(automation({ expires: NOW + 3_600_000 }), "a", NOW).next, null);
	});
});

it("looks again at once for what came due during a look, not for what that look couldn't start", () => {
	assert.equal(untilNext([NOW, NOW + 20, NOW + 500, null], NOW, NOW + 40), 0);
	assert.equal(untilNext([NOW, NOW + 500], NOW, NOW + 40), 460);
	assert.equal(untilNext([NOW, null], NOW, NOW + 40), Infinity);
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

describe("a time limit", () => {
	const code = automation({ action: { kind: "code", code: "" }, timeout: 60 });
	it("is an hour where none is set, and never there for the session's own agent", () => {
		assert.equal(cutOff({ ...code, timeout: null }, byHand(code, "a", NOW).running!), NOW + LIMIT * 1000);
		assert.equal(cutOff(automation(), byHand(automation(), "a", NOW).running!), null);
	});
	it("counts anew for a prompt code handed to a new agent, and not at all for one to the session", () => {
		const later = NOW + 50_000;
		const sent = (kind: "session" | "fresh") =>
			settled(byHand(code, "a", NOW), outcome({ result: { send: { prompt: "x", to: { kind } } } }), later);
		assert.equal(cutOff(sent("fresh"), sent("fresh").running!), later + 60_000);
		assert.equal(cutOff(sent("session"), sent("session").running!), null);
	});
});

it("needs someone when it paused itself, or was to run once and failed", () => {
	const failed = outcome({ state: "failed" });
	const last = byHand(automation({ failures: FAILURES_MAX - 1 }), "a", NOW);
	assert.ok(needsSomeone(last, settled(last, failed, NOW)));
	const once = byHand(
		automation({ trigger: { kind: "once", at: "2026-12-25T16:00", zone: "UTC" }, next: null }),
		"a",
		NOW,
	);
	assert.ok(needsSomeone(once, settled(once, failed, NOW)));
	assert.ok(!needsSomeone(once, settled(once, outcome(), NOW)));
	const daily = byHand(automation(), "a", NOW);
	assert.ok(!needsSomeone(daily, settled(daily, failed, NOW)));
});

it("gives a reminder late that was paused past its time, but not twice", () => {
	const trigger = { kind: "once", at: "2026-12-25T15:00", zone: "UTC" } as const;
	assert.equal(resumed(automation({ trigger }), NOW).next, NOW - 3_600_000);
	const ran = (manual: boolean) =>
		settled(
			{
				...byHand(automation({ trigger }), "a", NOW),
				running: { ...byHand(automation(), "a", NOW).running!, manual },
			},
			outcome(),
			NOW,
		);
	assert.equal(resumed(ran(false), NOW).next, null);
	assert.equal(resumed(ran(true), NOW).next, NOW - 3_600_000, "a run by hand is not it");
});

it("takes from code only what it knows", () => {
	assert.deepEqual(resultOf(null), {});
	assert.deepEqual(resultOf({ state: null, done: false }), { state: null, done: false });
	assert.deepEqual(resultOf({ send: { prompt: "x" } }), { send: { prompt: "x", to: { kind: "session" } } });
	const fresh = { send: { prompt: "x", to: { kind: "fresh", model: "m" } } };
	assert.deepEqual(resultOf({ send: { prompt: "x", to: "fresh", model: "m" } }), fresh);
	assert.deepEqual(resultOf(fresh), fresh, "as before 0.4");
	for (const wrong of [3, { stat: 1 }, { done: "yes" }, { send: "x" }, { send: { prompt: "x", to: "me" } }])
		assert.equal(typeof resultOf(wrong as never), "string", JSON.stringify(wrong));
});

it("finds what code returned among what it printed, whatever that looks like", () => {
	const line = '{"automation-result-7":{"state":"a\\nb"}}';
	const output = `==> text 1/2 <==\n${line}\n<console_output>\n{"automation-result":"mine"}\n{"automation-result-8":1}\n</console_output>`;
	assert.deepEqual(printed(output, "7"), { line, said: '{"automation-result":"mine"}\n{"automation-result-8":1}' });
});

it("tells the agent which automation, when it was due and how late it is", () => {
	const { running } = dueAt(automation(), "a", NOW + 12 * 60_000);
	const text = wakeText("Morning brief", PROMPT, DAILY, running!);
	assert.match(
		text,
		/^Automation "Morning brief", due Fri 2026-12-25 16:00 UTC, 12 minutes late:\n\nWrite the brief\./,
	);
});

describe("one that is called", () => {
	const event = (over: Partial<Automation> = {}) => automation({ trigger: { kind: "event" }, next: null, ...over });
	const from = { id: "call", at: NOW - 10 * LATE };
	it("starts with the oldest call, however long that waited, and is never over for lack of one", () => {
		const due = called(event(), 2, from.at);
		assert.deepEqual([due.next, due.waiting], [from.at, 2]);
		const now = dueAt(due, "a", NOW, from);
		assert.deepEqual([now.running?.event, now.running?.due, now.running?.missed, now.next], [from, from.at, 0, null]);
		assert.equal(dueAt(called(now, 2, from.at), "b", NOW, from).running?.id, "a", "one at a time");
		assert.equal(dueAt({ ...due, expires: NOW }, "a", NOW, from).running, null, "its end is its end");
		assert.ok(!isDone(event()));
		assert.ok(isDone(event({ expires: NOW })));
	});
	it("leaves an interval's shortest time between runs, an agent's where it starts one", () => {
		const after = (action: Automation["action"], result?: Outcome["result"]) => {
			let now = settled(byHand(event({ action }), "a", NOW), outcome({ result }), NOW + 1);
			if (now.running !== null) now = settled(now, outcome(), NOW + 2);
			return called(now, 1, NOW + 5).next! - NOW;
		};
		const code = { kind: "code", code: "" } as const;
		assert.deepEqual(
			[after(PROMPT), after(code), after(code, { send: { prompt: "x", to: { kind: "fresh" } } })],
			[60_000, 15_000, 60_000],
		);
	});
	it("gives a shell and an agent the call's text as text alone", () => {
		const data = `it's "$(touch x)" \`touch y\` \\ \n\`\`\`\0`;
		assert.equal(withEvent("echo", "it's\0"), `export AUTOMATION_EVENT='it'\\''s'\necho`);
		const text = wakeText(
			"N",
			{ prompt: "Look.", to: { kind: "session" } },
			{ kind: "event" },
			byHand(event(), "a", NOW).running!,
			{
				at: NOW,
				data,
			},
		);
		assert.equal(text.match(/```/g)?.length, 2, "only its own fence");
		assert.deepEqual(JSON.parse(/```json\n(.*)\n```/.exec(text)![1]!).data, data);
	});
});

describe("a tool that isn't there", () => {
	const hourly = automation({ action: { kind: "code", code: "" }, trigger: { kind: "every", seconds: 3600 } });
	const lacks = (said: string) => outcome({ state: "failed", said });
	const gone = lacks("so far\nTypeError: tools.mcp__executor__call does not exist. await api(...) (line 2)");
	it("is no failure for a day, and then one like any other", () => {
		const first = settled(byHand(hourly, "a", NOW), gone, NOW);
		// By hand it is told at once.
		assert.deepEqual([first.failures, first.waits?.for], [1, undefined]);
		const due = (now: Automation, at: number) => settled(dueAt({ ...now, next: at }, "x", at), gone, at);
		const waits = due(due(hourly, NOW), NOW + 3_600_000);
		assert.deepEqual(
			[waits.failures, waits.runs, waits.history, waits.waits],
			[0, 0, [], { for: "mcp__executor__call", since: NOW }],
		);
		const late = due(waits, NOW + GRACE);
		assert.deepEqual([late.failures, late.history.length, late.waits?.since], [1, 1, NOW]);
		const back = settled(dueAt({ ...waits, next: NOW }, "x", NOW), outcome(), NOW);
		assert.equal(back.waits, null);
		const once = automation({ ...hourly, trigger: { kind: "once", at: "2026-12-25T16:00", zone: "UTC" } });
		assert.equal(settled(dueAt(once, "a", NOW), gone, NOW).failures, 1);
	});
	it("is known by what a script says of it", () => {
		for (const said of [
			"Error: Tool mcp__x__y is not available: mcp__x is still connecting after a minute",
			'Error: mcp: the MCP server "x" is not connected: refused',
			"Error: mcp: server 01a2 is not connected",
		])
			assert.ok(settled(dueAt({ ...hourly, next: NOW }, "a", NOW), lacks(said), NOW).waits, said);
		assert.equal(settled(dueAt({ ...hourly, next: NOW }, "a", NOW), lacks("Error: 500"), NOW).waits, null);
		const printed = "note: Tool foo is not available in this plan\nError: the API answered 500";
		assert.equal(settled(dueAt({ ...hourly, next: NOW }, "a", NOW), lacks(printed), NOW).waits, null);
	});
});
