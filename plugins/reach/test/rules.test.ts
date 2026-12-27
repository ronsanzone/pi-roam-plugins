/// <reference lib="esnext.temporal" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type Notice, type Quiet, WORKER_PATH } from "../contract.ts";
import type { Line } from "../lines-store.ts";
import { answerOf, isHook } from "../provider-hark.ts";
import { outcomeOf } from "../provider-push.ts";
import { isTheirs, type Texted } from "../provider-texts.ts";
import { awakeAt, dueAt, isOnItDue, onItAfter, orderOf, triedAt, worstOf } from "../rules.ts";
import { WORKER_SCRIPT } from "../worker-script.ts";

const LA = "America/Los_Angeles";
const la = (text: string) => Temporal.ZonedDateTime.from(`${text}[${LA}]`).epochMilliseconds;
const NIGHT: Quiet = { on: true, from: "22:00", to: "07:00", zone: LA };

describe("the quiet hours", () => {
	it("hold until they end, before and after midnight", () => {
		assert.equal(awakeAt(la("2026-12-25T23:15"), NIGHT), la("2026-12-26T07:00"));
		assert.equal(awakeAt(la("2026-12-26T03:00"), NIGHT), la("2026-12-26T07:00"));
		assert.equal(awakeAt(la("2026-12-25T22:00"), NIGHT), la("2026-12-26T07:00"));
	});
	it("hold nothing outside them, at their end, or off", () => {
		for (const time of ["2026-12-26T07:00", "2026-12-25T21:59", "2026-12-25T12:00"])
			assert.equal(awakeAt(la(time), NIGHT), la(time));
		assert.equal(awakeAt(la("2026-12-26T03:00"), { ...NIGHT, on: false }), la("2026-12-26T03:00"));
	});
	it("may lie within a day, and end by the clock on a night it changes", () => {
		const nap = { ...NIGHT, from: "13:00", to: "14:30" };
		assert.equal(awakeAt(la("2026-12-25T13:10"), nap), la("2026-12-25T14:30"));
		assert.equal(awakeAt(la("2026-03-07T23:00"), NIGHT), la("2026-03-08T07:00"));
	});
	it("let through what can't wait", () => {
		const night = la("2026-12-26T03:00");
		assert.equal(dueAt("now", night, NIGHT), night);
		assert.equal(dueAt("normal", night, NIGHT), la("2026-12-26T07:00"));
	});
});

describe("the word that an answer is coming", () => {
	const first = onItAfter(undefined, 10_000, 3_000);
	it("goes once it is due, once for texts close together", () => {
		assert.deepEqual(
			[12_999, 13_000].map((now) => isOnItDue(first, now)),
			[false, true],
		);
		const sent = { ...first, sent: true };
		assert.equal(onItAfter(first, 12_000, 3_000), first);
		assert.equal(isOnItDue(onItAfter(sent, 60_000, 3_000), 63_000), false);
		assert.deepEqual(onItAfter(sent, 80_000, 3_000), { due: 83_000, sent: false });
	});
	it("never goes late for an old text, and a new one after it gets its own", () => {
		assert.equal(isOnItDue(first, 13_000 + 3_600_000), false);
		assert.deepEqual(onItAfter(first, 3_600_000, 3_000), { due: 3_603_000, sent: false });
	});
});

describe("a try", () => {
	const notice: Notice = {
		id: "n",
		session: ids.session("s"),
		title: "t",
		text: "x",
		urgency: "normal",
		state: "waiting",
		at: 0,
		due: 0,
		tries: 0,
		sent: null,
	};
	it("is enough with one device", () => {
		assert.equal(outcomeOf([410, 201]), "sent");
		assert.deepEqual(triedAt(notice, "sent", 5), { ...notice, state: "sent", sent: 5 });
	});
	it("is made again when it may go later, and given up on in the end", () => {
		assert.equal(outcomeOf([400, 503]), "again");
		let now: Notice = notice;
		let tries = 0;
		while (now.state === "waiting" && tries < 10) {
			now = triedAt(now, "again", now.due);
			tries++;
		}
		assert.equal(now.state, "failed");
		assert.equal(tries, 5);
		assert.ok(now.due > 2 * 3_600_000, "over hours");
	});
	it("is not made again after a refusal, or with no device", () => {
		assert.equal(triedAt(notice, outcomeOf([400]), 5).state, "failed");
		assert.equal(triedAt(notice, outcomeOf([]), 5).state, "nowhere");
	});
});

describe("a text", () => {
	const line = { since: 1_000_000, channel: { from: ["+14155550123", "me@example.com"] } } as Line;
	const text: Texted = {
		id: 1,
		guid: "g",
		sender: "+14155550123",
		is_from_me: false,
		text: "hi",
		created_at: new Date(2_000_000).toISOString(),
	};
	it("is taken from the owner's own number or address", () => {
		assert.equal(isTheirs(text, line), true);
		assert.equal(isTheirs({ ...text, sender: "Me@Example.com" }, line), true);
	});
	it("is not taken from anyone else, a group, the bot itself, or from before", () => {
		for (const other of [
			{ sender: "+14155550124" },
			{ sender: "" },
			{ sender: "+1415555x0123" },
			{ sender: "+14155550123@example.com" },
			{ sender: "urn:biz:+14155550123" },
			{ is_group: true },
			{ is_from_me: true },
			{ created_at: new Date(900_000).toISOString() },
		])
			assert.equal(isTheirs({ ...text, ...other }, line), false, JSON.stringify(other));
	});
});

describe("an answer on Hark", () => {
	it("is what was pressed, never words, and nothing when it ran out", () => {
		assert.deepEqual(answerOf({ status: "pending" }), { over: false });
		assert.deepEqual(answerOf({ status: "approved" }), { over: true, words: "Approved" });
		assert.deepEqual(answerOf({ status: "replied", text: "Send the keys" } as never), { over: true });
		for (const status of ["expired", "canceled", "constructor"])
			assert.deepEqual(answerOf({ status }), { over: true });
	});
	it("is asked for at a service's own address only", () => {
		assert.equal(isHook("https://sidetone.page/hooks/whk_abc-1"), true);
		for (const other of [
			"http://sidetone.page/hooks/whk_a",
			"https://hark.fyi/hooks/whk_a",
			"https://sidetone.page.evil.com/hooks/whk_a",
			"https://sidetone.page/hooks/whk_a/../x",
		])
			assert.equal(isHook(other), false, other);
	});
});

it("puts a question a press answers on Hark, and nothing else", () => {
	assert.deepEqual([orderOf("approve")[0], orderOf("yes_no")[0]], ["hark", "hark"]);
	for (const ask of ["none", "reply"] as const) assert.equal(orderOf(ask).includes("hark"), false);
	assert.equal(worstOf(["nowhere", "refused", "again"]), "again");
	assert.equal(worstOf([]), "nowhere");
});

it("serves a script that parses, under its own scope", () => {
	assert.doesNotThrow(() => new Function("self", WORKER_SCRIPT));
	assert.match(WORKER_PATH, /^\/x\/ronsanzone\.reach\//);
});
