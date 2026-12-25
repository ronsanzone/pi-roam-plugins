/// <reference lib="esnext.temporal" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type Notice, type Quiet, WORKER_PATH } from "../contract.ts";
import { awakeAt, dueAt, triedAt } from "../rules.ts";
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
		assert.deepEqual(triedAt(notice, [410, 201], 5), { ...notice, state: "sent", sent: 5 });
	});
	it("is made again when the push service may take it later, and given up on in the end", () => {
		let now: Notice = notice;
		let tries = 0;
		while (now.state === "waiting" && tries < 10) {
			now = triedAt(now, [503], now.due);
			tries++;
		}
		assert.equal(now.state, "failed");
		assert.equal(tries, 5);
		assert.ok(now.due > 2 * 3_600_000, "over hours");
	});
	it("is not made again after a refusal, or with no device", () => {
		assert.equal(triedAt(notice, [400], 5).state, "failed");
		assert.equal(triedAt(notice, [], 5).state, "nowhere");
	});
});

it("serves a script that parses, under its own scope", () => {
	assert.doesNotThrow(() => new Function("self", WORKER_SCRIPT));
	assert.match(WORKER_PATH, /^\/x\/ronsanzone\.reach\//);
});
