import assert from "node:assert/strict";
import { it } from "node:test";
import type { Automation } from "../contract.ts";
import { blank, changeFrom, draftOf, lacks, madeFrom } from "../draft.ts";
import { actionOf, triggerOf } from "../given.ts";
import { messages } from "../messages.ts";
import { made } from "../rules.ts";
import type { Trigger } from "../trigger.ts";
import { away, lasted, triggerWords } from "../words.ts";

const zone = "America/Chicago";
const NOW = Date.UTC(2026, 11, 25, 16);

it("says when an automation runs", () => {
	const cron = (text: string): Trigger => ({ kind: "cron", cron: text, zone });
	const table: [Trigger, string][] = [
		[cron("0 8 * * *"), "Every day at 8:00 AM"],
		[cron("30 8 * * 1-5"), "Weekdays at 8:30 AM"],
		[cron("0 18 * * 0,3"), "Sunday and Wednesday at 6:00 PM"],
		[cron("0 8,20 * * *"), "Every day at 8:00 AM and 8:00 PM"],
		[cron("0 */6 * * *"), "Every 6 hours"],
		[cron("0 */3 * * *"), "Every 3 hours"],
		[cron("*/15 * * * *"), "Every 15 minutes"],
		[cron("0 9 1 * *"), "Day 1 of each month at 9:00 AM"],
		[cron("*/10 9-17 * * 1-5"), "*/10 9-17 * * 1-5"],
		[{ kind: "every", seconds: 5_400 }, "Every 90 minutes"],
		[{ kind: "every", seconds: 86_400 }, "Every 24 hours"],
	];
	for (const [trigger, words] of table)
		assert.equal(triggerWords(trigger, "en", messages).replace(/\u202f/g, " "), words, JSON.stringify(trigger));
});

it("says how far off a time is, and how long a run took", () => {
	const minute = 60_000;
	assert.deepEqual(
		[8.75 * 60 * minute, 59.6 * minute, 30_000, -2 * 24 * 60 * minute].map((ms) => away(ms, "en")),
		["in 9 hours", "in 1 hour", "in 30 seconds", "2 days ago"],
	);
	assert.deepEqual(
		[20, 1_340, 12_000, 3 * minute + 20_000, 65 * minute, 120 * minute].map((ms) => lasted(ms, "en")),
		["0.1s", "1.3s", "12s", "3m 20s", "1h 5m", "2h"],
	);
});

it("keeps what an automation is through its form, and gives back only what changed", () => {
	const model = { provider: "p", model: "m", thinking: "low" } as never;
	const table: Pick<Automation, "action" | "trigger" | "expires" | "timeout">[] = [
		{
			action: { kind: "prompt", prompt: "x", to: { kind: "fresh", model } },
			trigger: { kind: "cron", cron: "5 8 * * 1,5", zone },
			expires: new Date("2027-03-01T09:00").getTime(),
			timeout: 5_400,
		},
		{
			action: { kind: "prompt", prompt: "x", to: { kind: "session" } },
			trigger: { kind: "cron", cron: "*/10 9-17 * * *", zone },
			expires: null,
			timeout: null,
		},
		{
			action: { kind: "code", code: "return" },
			trigger: { kind: "every", seconds: 90 },
			expires: null,
			timeout: 90,
		},
		{
			action: { kind: "shell", command: "ls" },
			trigger: { kind: "once", at: "2027-03-01T09:00", zone },
			expires: null,
			timeout: 7_200,
		},
	];
	for (const each of table) {
		const draft = draftOf("A", made({ ...each, state: null }, NOW), NOW);
		const given = madeFrom(draft);
		assert.deepEqual(triggerOf(given.trigger, NOW), each.trigger);
		assert.deepEqual(actionOf(given.action), each.action);
		assert.deepEqual([given.expires, given.timeout], [each.expires, each.timeout]);
		assert.deepEqual(changeFrom({ ...draft, name: "B" }, draft), {});
		assert.deepEqual(changeFrom({ ...draft, limit: "" }, draft), each.timeout === null ? {} : { timeout: null });
	}
	assert.deepEqual([blank(NOW), { ...blank(NOW), name: "A" }, { ...blank(NOW), name: "A", body: "x" }].map(lacks), [
		"name",
		"body",
		undefined,
	]);
});
