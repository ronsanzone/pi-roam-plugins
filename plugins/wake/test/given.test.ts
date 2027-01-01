import assert from "node:assert/strict";
import { it } from "node:test";
import { outsideOf } from "../address.ts";
import type { ActionGiven, TriggerGiven } from "../contract.ts";
import { actionOf, triggerOf } from "../given.ts";

const NOW = Date.UTC(2026, 11, 25, 16);
const zone = "UTC";

it("reads a trigger in any of the ways people and agents write one", () => {
	const table: [TriggerGiven, unknown][] = [
		[
			{ kind: "every", minutes: 30 },
			{ kind: "every", seconds: 1800 },
		],
		[
			{ kind: "every", hours: 1, minutes: 30 },
			{ kind: "every", seconds: 5400 },
		],
		[
			{ kind: "once", at: "2027-03-01 09:00:00", zone },
			{ kind: "once", at: "2027-03-01T09:00", zone },
		],
		[
			{ kind: "days", time: "8:05", zone },
			{ kind: "cron", cron: "5 8 * * *", zone },
		],
		[
			{ kind: "days", days: ["Friday", "mon", "Mon"], time: "08:00", zone },
			{ kind: "cron", cron: "0 8 * * 1,5", zone },
		],
		[
			{ kind: "cron", cron: " 0  8 * * 1-5 ", zone },
			{ kind: "cron", cron: "0 8 * * 1-5", zone },
		],
	];
	for (const [given, wanted] of table) assert.deepEqual(triggerOf(given, NOW), wanted, JSON.stringify(given));
	assert.equal((triggerOf({ kind: "in", minutes: 20 }, NOW) as { kind: string }).kind, "once");
});

it("says in words what is wrong with one, with the right shape", () => {
	const table: [TriggerGiven, RegExp][] = [
		[{ kind: "every" }, /every needs seconds, minutes or hours: \{ kind: "every", minutes: 30 \}/],
		[{ kind: "in", seconds: 5 }, /a minute or more/],
		[{ kind: "once" }, /once needs a time/],
		[{ kind: "once", at: "2027-03-01T09:00Z" }, /has an offset: give the wall-clock time.*and a zone/],
		[{ kind: "once", at: "tomorrow" }, /tomorrow is no time/],
		[{ kind: "days", days: ["mon"] }, /days needs a time of day/],
		[{ kind: "days", days: ["someday"], time: "08:00" }, /there is no day someday/],
		[{ kind: "days", days: [], time: "08:00" }, /at least one day/],
		[{ kind: "cron" }, /cron needs an expression/],
	];
	for (const [given, wanted] of table) assert.match(String(triggerOf(given, NOW)), wanted, JSON.stringify(given));
});

it("reads an action, and refuses fields that aren't its own", () => {
	const model = { provider: "p", model: "m", thinking: "low" } as never;
	const table: [ActionGiven, unknown][] = [
		[
			{ kind: "prompt", prompt: "x" },
			{ kind: "prompt", prompt: "x", to: { kind: "session" } },
		],
		[
			{ kind: "prompt", prompt: "x", to: "fresh", model },
			{ kind: "prompt", prompt: "x", to: { kind: "fresh", model } },
		],
		[
			{ kind: "shell", command: "ls" },
			{ kind: "shell", command: "ls" },
		],
	];
	for (const [given, wanted] of table) assert.deepEqual(actionOf(given), wanted);
	assert.match(String(actionOf({ kind: "shell", code: "x" })), /needs its command/);
	assert.match(String(actionOf({ kind: "code", code: "x", to: "fresh" })), /belong to a prompt/);
	assert.match(String(actionOf({ kind: "prompt", prompt: "x", model })), /only a new agent/);
});

it("finds the name it is called by from elsewhere", () => {
	assert.equal(outsideOf(["localhost:8799", "mac.ts.net", "mac.ts.net:10000"]), "mac.ts.net:10000");
	assert.equal(outsideOf(["127.0.0.1"]), undefined);
});
