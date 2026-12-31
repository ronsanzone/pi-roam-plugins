// What a bot is at and what it says, from its chats' facts and its feed: pure rules, so plain calls.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ChildRow, EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord, LiveState } from "@earendil-works/pi-roam/v1/web";
import {
	answerOf,
	type Chat,
	latestThought,
	mainOf,
	opening,
	roomOf,
	sayingOf,
	standingOf,
	topicOf,
} from "../rules.ts";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const chat = (name: string, status: Chat["status"], ago = 0): Chat => ({
	workspace: ids.workspace(name),
	name,
	touchedAt: (NOW - ago) as EpochMs,
	status,
	row: {} as ChildRow,
});
const never = () => 0;
const standing = (...chats: Chat[]) => {
	const { mood, chat: from, others } = standingOf(chats, never, NOW);
	return [mood, from?.name, others];
};

it("opens the chat named as the bot, else its first", () => {
	const chats = [chat("b", "idle"), chat("a", "idle"), chat("Mycroft", "idle")];
	assert.equal(mainOf(" mycroft", chats)?.name, "Mycroft");
	const byId = [...chats].sort((x, y) => (x.workspace < y.workspace ? -1 : 1));
	assert.equal(mainOf("Holmes", chats), byId[0]);
	assert.equal(mainOf("Holmes", []), undefined);
});

it("follows the chat at work that moved last, before a failure and an answer", () => {
	assert.deepEqual(
		standing(chat("f", "failed"), chat("u", "unread"), chat("w1", "working", 9), chat("w2", "working", 3)),
		["working", "w2", 1],
	);
	assert.deepEqual(standing(chat("u", "unread"), chat("f", "failed", 5)), ["failed", "f", 0]);
	assert.deepEqual(standing(chat("u1", "unread", 9), chat("u2", "unread", 2)), ["answer", "u2", 0]);
});

it("lets a failure go once its chat was opened, or after a day", () => {
	const failed = chat("f", "failed", HOUR);
	assert.equal(standingOf([failed], () => NOW - HOUR, NOW).mood, "idle");
	assert.equal(standingOf([failed], () => NOW - 2 * HOUR, NOW).mood, "failed");
	assert.deepEqual(standing(chat("f", "failed", 25 * HOUR)), ["asleep", undefined, 0]);
});

it("is free, then sleeps after half a day without anything", () => {
	assert.deepEqual(standing(chat("a", "idle", HOUR)), ["idle", undefined, 0]);
	assert.deepEqual(standing(chat("a", "idle", 13 * HOUR)), ["asleep", undefined, 0]);
	assert.deepEqual(standing(), ["idle", undefined, 0]);
});

it("says whole sentences, without Markdown", () => {
	assert.equal(
		latestThought("Read it. It asks for **Screen Recording**; see [why](https://x.y).", false),
		"It asks for Screen Recording; see why.",
	);
	assert.equal(latestThought("Reading the code first. Now I", true), "Reading the code first.");
	assert.equal(
		latestThought("Nothing it sees leaves the mini. Good.", false),
		"Nothing it sees leaves the mini. Good.",
	);
	assert.equal(latestThought("Look:\n```sh\nrm -rf /\n```", false), "Look:");
	assert.equal(
		opening("It's safe to keep on. I wrote it down.\n\n- one\n- two"),
		"It's safe to keep on. I wrote it down.",
	);
	assert.equal(opening(`${"a".repeat(80)}. ${"b".repeat(80)}.`), `${"a".repeat(80)}.`);
	assert.equal(opening(""), "");
});

const entry = (role: string, ...content: object[]) => ({ model: [{ role, content }] }) as unknown as EntryRecord;
const text = (said: string) => ({ type: "text", text: said });
const call = (id: string, name: string, args: object) => ({ type: "toolCall", id, name, arguments: args });

it("speaks its newest words, else the step it is on, never those of an earlier run", () => {
	const old = [entry("assistant", text("Old news.")), entry("user", text("Go on"))];
	assert.equal(sayingOf(old, undefined), undefined);
	const reading = [...old, entry("assistant", call("1", "read", { path: "a.ts" }))];
	const live = { tools: [{ callId: "1", name: "read", status: "running" }] } as unknown as LiveState;
	assert.deepEqual(sayingOf(reading, live), { kind: "step", step: { name: "read", args: { path: "a.ts" } } });
	const nested = {
		...live,
		nestedTools: [
			{ name: "bash", status: "done", arguments: {} },
			{ name: "edit", status: "running", arguments: { path: "b.ts" } },
		],
	} as unknown as LiveState;
	assert.deepEqual(sayingOf(reading, nested), { kind: "step", step: { name: "edit", args: { path: "b.ts" } } });
	const said = [...reading, entry("assistant", text("Found it."), call("2", "read", {}))];
	assert.deepEqual(sayingOf(said, live), { kind: "words", text: "Found it." });
	const writing = {
		generation: { attempt: 1, message: { role: "assistant", content: [text("Now the tests. And")] } },
	};
	assert.deepEqual(sayingOf(said, writing as unknown as LiveState), { kind: "words", text: "Now the tests." });
	assert.equal(
		answerOf([...said, entry("assistant", text("All done. Two files changed."))]),
		"All done. Two files changed.",
	);
});

it("stands in the line over the message box only beside what is there, and speaks in what is free", () => {
	const line = (width: number, chip: number, basis = 112) =>
		roomOf({ line: width, start: { basis, chip }, end: 40, gaps: 16 });
	assert.equal(line(378, 0, 0), 278);
	assert.equal(line(378, 190), 88);
	// A long chip gives way for the bot, not for its words, and only so far.
	assert.equal(line(378, 400), 0);
	assert.equal(line(250, 400), undefined);
	// A short one keeps its slot, or the line would break.
	assert.equal(line(200, 60), undefined);
});

it("tells what an app is about from the words of its name", () => {
	assert.deepEqual(
		["Consume list", "To-do", "TO DO", "Reading list", "Runs in May", "Reminders", "Vision board"].map(topicOf),
		["watching", "tasks", "tasks", "books", "exercise", "reminders", undefined],
	);
});
