// Reminders through the real server and helper protocol, with made-up reminders: who may do what, and what an agent's
// tools answer. That the Swift helper does the same to the Mac's own is tried by hand.
import assert from "node:assert/strict";
import { after, afterEach, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
	kindServer,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { RemindersKind } from "../contract.ts";
import { applePlugin } from "../plugin.ts";
import { inOrder, isLate, nearDay } from "../rules.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
before(() => {
	process.env.RONSANZONE_APPLE_HELPER = fileURLToPath(new URL("fixtures/made-up.mjs", import.meta.url));
});
after(() => {
	delete process.env.RONSANZONE_APPLE_HELPER;
});
afterEach(() => {
	delete process.env.MADE_UP_ACCESS;
});

it("lets a Viewer read, a Participant write and an Editor ask", async () => {
	process.env.MADE_UP_ACCESS = "unasked";
	const k = await kindServer({ name: applePlugin.name, root: ROOT, server }, RemindersKind, context);
	try {
		const reminders = await k.thingIn(k.pi);
		for (const [role, writes, asks] of [
			["viewer", false, false],
			["participant", true, false],
			["editor", true, true],
		] as const) {
			const person = await k.person(role);
			await k.role(k.pi, reminders, { kind: "person", person: person.person }, role);
			await k.holding(person, k.pi, reminders, async (ref, ctx) => {
				assert.ok(ref.board !== undefined);
				assert.equal(ref.change !== undefined, writes);
				assert.equal(ref.ask !== undefined, asks);
				if (!asks) return;
				await until(ref.board, ({ access }) => access === "unasked", within("no access yet", ctx));
				await ref.ask!({}, ctx);
				await until(ref.board, ({ access }) => access === "allowed", within("access", ctx));
				const made = await ref.add!({ title: "Call the dentist", due: "2099-01-02T15:00" }, ctx);
				await until(ref.board, (all) => all.reminders.some(({ id }) => id === made.id), within("it", ctx));
			});
		}
	} finally {
		await k.close();
	}
});

it("lets an agent add, read and tick off by a list's name", async () => {
	let t: TestServer | undefined;
	let h: TestHarness | undefined;
	try {
		t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [ROOT] }, context);
		const code = `
			const no = await tools.ronsanzone__apple__reminders__list({}).catch((e) => String(e));
			await tools.ronsanzone__apple__reminders__make({});
			const made = await tools.ronsanzone__apple__reminders__add({ title: "Call the dentist", due: "2099-01-02T15:00", list: "work" });
			const work = await tools.ronsanzone__apple__reminders__list({ list: "Work" });
			await tools.ronsanzone__apple__reminders__change({ id: made.id, done: true });
			const after = await tools.ronsanzone__apple__reminders__list({ list: "Work" });
			const wrong = await tools.ronsanzone__apple__reminders__add({ title: "x", list: "Wrk" }).catch((e) => String(e));
			return { no, made, work: work.reminders.map((x) => x.title), after: after.reminders.map((x) => x.title), wrong };`;
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Remind me.", context)).status, "done");
		const { text } = h.results()[0]!;
		const said = JSON.parse(text.slice(text.indexOf("{")));
		assert.match(said.no, /See make/);
		assert.deepEqual(
			[said.made.list, said.made.due, said.made.when],
			["Work", "2099-01-02T15:00", "Friday, 2 January 2099 at 15:00"],
		);
		assert.deepEqual(said.work, ["Send the slides to Maya", "Book a room for the review", "Call the dentist"]);
		assert.deepEqual(said.after, ["Send the slides to Maya", "Book a room for the review"]);
		assert.match(said.wrong, /Home, Work, Trip to Lisbon, Books/);
	} finally {
		try {
			await h?.close(context);
		} finally {
			await t?.close(context);
		}
	}
});

it("knows late from due, and puts the first due first", () => {
	const now = new Date(2027, 0, 1, 12, 0);
	assert.deepEqual(
		["2026-12-31", "2027-01-01", "2027-01-01T11:59", "2027-01-01T12:01"].map((due) => isLate(due, now)),
		[true, false, true, false],
	);
	assert.deepEqual(
		["2026-12-31T08:00", "2027-01-01", "2027-01-02", "2027-01-03"].map((due) => nearDay(due, now)),
		[-1, 0, 1, undefined],
	);
	const due = (at: string | null) => ({
		id: "",
		list: "",
		title: "",
		notes: "",
		due: at,
		repeats: false,
		done: false,
	});
	assert.deepEqual(
		[due(null), due("2027-01-02T09:00"), due("2027-01-02")].sort(inOrder).map((each) => each.due),
		["2027-01-02", "2027-01-02T09:00", null],
	);
});
