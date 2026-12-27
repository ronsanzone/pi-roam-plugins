// The wake-up on a real server with real session workers and scripted models.
import assert from "node:assert/strict";
import { access, cp, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonValue,
	Request,
	type RequestId,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	ConversationChoice,
	ROOT_MAIN,
	SessionControl,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { COORDINATOR_RULES, RULES_NAME } from "../brief.ts";
import { type Plan as Board, type CoordinatorId, CoordinatorKind, type Wake } from "../contract.ts";
import { CoordinatorKindV2 } from "../contract-v2.ts";
import { projectsPlugin } from "../plugin.ts";
import { madeOn, notOffered } from "../session.ts";
import { Coordinators } from "../store.ts";
import { renewOnce } from "../watch.ts";
import { COORDINATOR_RULES as RULES_V1 } from "./fixtures/v0.1.0/brief.ts";
import { Coordinators as CoordinatorsV1 } from "./fixtures/v0.1.0/store.ts";
import { COORDINATOR_RULES as RULES_V031 } from "./fixtures/v0.3.1/brief.ts";
import { Coordinators as CoordinatorsV2 } from "./fixtures/v0.3.1/store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const NEWS = "Worker news (";

process.env.LOCAL_PROJECTS_TICK_MS = "100";
process.env.LOCAL_PROJECTS_GATHER_MS = "300";
process.env.LOCAL_PROJECTS_GAP_MS = "300";
process.env.LOCAL_PROJECTS_STALL_MS = "2000";

let t: TestServer;
let folder: string;
let owner: PagePerson;
let home: WorkspaceId;
let thing: CoordinatorId;
/** The version the server runs: a fixture's, or today's. */
let version: "0.1.0" | "0.3.1" | "now" = "now";

type Scope = Parameters<Parameters<TestServer["host"]["root"]>[0]>[0];
const server = <T>(fn: (ctx: Scope) => Promise<T>) => t.host.root(fn, context);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A server with the plugin as `from` has it, and an empty project. */
async function serve(from: string): Promise<void> {
	folder = await realpath(await mkdtemp(join(tmpdir(), "projects-")));
	// A copy without node_modules: the Pi Roam in there holds plugins of its own, and none may lie inside another.
	await install(from);
	t = await testServer({ plugins: [join(folder, "plugin"), TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	home = await server(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const input = { folder: ids.folder(folder) };
		return (
			await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: "repo", input, by }, ctx)
		).workspace;
	});
}
beforeEach(() => serve(ROOT));
/** The same with the plugin as version `earlier` had it. */
async function serveEarlier(earlier: "0.1.0" | "0.3.1"): Promise<void> {
	await t.close(context);
	await rm(folder, { recursive: true, force: true });
	await serve(join(ROOT, `test/fixtures/v${earlier}`));
	version = earlier;
}
/** Today's plugin in its place, applied while the sessions run, as on a person's Pi. */
async function upgrade(): Promise<void> {
	await install(ROOT);
	await until(t.plugins, ({ dirty }) => dirty.length > 0, within("the edit seen", context));
	await t.apply(context);
	version = "now";
}
afterEach(async () => {
	version = "now";
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

/** Puts the plugin's files from `from` where the test's server loads them. */
async function install(from: string): Promise<void> {
	for (const name of await readdir(join(folder, "plugin")).catch(() => [])) await rm(join(folder, "plugin", name));
	for (const name of await readdir(from)) {
		if (/\.(tsx?|json)$/.test(name)) await cp(join(from, name), join(folder, "plugin", name));
	}
}

/** A model that says `script`, an answer a request. */
async function model(...script: string[]): Promise<ModelChoice> {
	const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
	return { provider, model: ids.model("faux-1"), thinking: "off" };
}
const calls = (...tools: readonly (readonly [string, JsonValue])[]) =>
	callAnswer("codemode", {
		code: `const out = []; for (const [tool, args] of ${JSON.stringify(tools)}) { try { out.push(await tools["ronsanzone__projects__coordinator__" + tool](args)); } catch (e) { out.push("REFUSED " + e.message); } } return JSON.stringify(out);`,
	});
/** A model's turn that ends only once `file` is there. */
const waits = (file: string) =>
	callAnswer("codemode", {
		code: `return await tools.bash({ command: "touch ${folder}/${file}.began; while [ ! -e ${folder}/${file} ]; do sleep 0.1; done" })`,
	});
const began = async (file: string) => {
	while (
		!(await access(join(folder, `${file}.began`)).then(
			() => true,
			() => false,
		))
	)
		await pause(50);
};
const go = (file: string) => writeFile(join(folder, file), "");

/** The project's coordinator, on `choice`; its session. */
async function coordinator(choice: ModelChoice, limit = 4): Promise<SessionId> {
	thing = await server(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = { model: choice, limit };
		return (
			await makeThing(
				await ctx.get(Things, {}),
				CoordinatorKind,
				{ workspace: home, name: "Coordinator", input, by },
				ctx,
			)
		).thing;
	});
	return (await boardWhen(({ coordinator }) => coordinator !== null)).coordinator!;
}
const board = (): Promise<Board> =>
	server(async (ctx) => {
		const store = await ctx.get({ "0.1.0": CoordinatorsV1, "0.3.1": CoordinatorsV2, now: Coordinators }[version], {});
		return (await store.read({ thing }, ctx))!.board as Board;
	});
async function boardWhen(is: (board: Board) => boolean): Promise<Board> {
	for (let n = 0; n < 400; n++) {
		const now = await board();
		if (is(now)) return now;
		await pause(50);
	}
	throw new Error(`the board never came to it: ${JSON.stringify(await board())}`);
}

const asOwner = async <T>(fn: (ctx: Scope) => Promise<T>): Promise<T> =>
	(await t.client(owner, context)).root(fn as never, context) as Promise<T>;
const conversation = (session: SessionId, ctx: Scope) =>
	ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
const say = (session: SessionId, text: string, whenBusy: "steer" | "followUp" = "steer") =>
	asOwner(async (ctx) => {
		await withTicks(await conversation(session, ctx), "send")!.submit(
			{ parts: [text], whenBusy, requestId: uuidv7() },
			ctx,
		);
	});
const heard = (session: SessionId, text: string) =>
	asOwner(async (ctx) => {
		const feed = withTicks(await conversation(session, ctx), "read")!;
		await until(feed.view, (view) => JSON.stringify(view).includes(text), within(`"${text}"`, ctx));
	});
/** The entries of `session` that hold `text`. */
const entriesWith = (session: SessionId, text: string) =>
	asOwner(async (ctx) => {
		const { items } = await withTicks(await conversation(session, ctx), "read")!.entries(
			{ limit: 100, order: "ascending" },
			ctx,
		);
		return (items as unknown[]).map((entry) => JSON.stringify(entry)).filter((entry) => entry.includes(text));
	});
/** That `session` got `count` batches, also a good while later. */
async function batches(session: SessionId, count: number): Promise<void> {
	for (let n = 0; n < 200 && (await entriesWith(session, NEWS)).length < count; n++) await pause(50);
	await pause(1_500);
	assert.equal((await entriesWith(session, NEWS)).length, count);
}

it("wakes the coordinator once with a worker's report, also after a restart", async () => {
	const worker = await model("The login works again.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Fix the login", brief: "Login is broken.", model: worker }]),
			"Handed out.",
			"The login is fixed.",
			"Woken once too often.",
		),
	);
	await say(lead, "Fix the login");
	await heard(lead, "The login is fixed.");
	await batches(lead, 1);
	const [news] = await entriesWith(lead, NEWS);
	assert.match(news!, /finished · .*Fix the login.*The login works again\./);
	const now = await board();
	assert.deepEqual(
		now.workers.map(({ name, awaiting, news, outgoing }) => ({ name, awaiting, news, outgoing })),
		[{ name: "Fix the login", awaiting: false, news: [], outgoing: [] }],
	);
	assert.equal((await entriesWith(now.workers[0]!.session, "Login is broken.")).length, 1, "one brief");

	t = await t.restart(context);
	await batches(lead, 1);
	assert.equal((await entriesWith(lead, "Woken once too often.")).length, 0);
});

it("tells of a worker that finishes only after a restart, once", async () => {
	const worker = await model(waits("go"), "Done after the restart.", "Done after the restart.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Slow", brief: "Take your time.", model: worker }]),
			"Handed out.",
			"Heard it.",
		),
	);
	await say(lead, "Go");
	await began("go");
	await heard(lead, "Handed out.");
	t = await t.restart(context);
	await go("go");
	await batches(lead, 1);
	assert.match((await entriesWith(lead, NEWS))[0]!, /Slow/);
});

it("sends a batch again after a crash between the send and its record, and the session takes it once", async () => {
	const lead = await coordinator(await model("Heard.", "Woken once too often."));
	const wake: Wake = { items: [], more: 0, stalled: [] };
	const batch = { id: "crash-1", text: `${NEWS}1). As it was sent before the crash.`, wake };
	const author = { kind: "plugin", plugin: projectsPlugin.name, name: "Worker news" } as const;
	// Sent, and the server gone before it wrote that down.
	await server(async (ctx) =>
		(await ctx.get(SessionControl, { session: lead })).send(
			{ text: batch.text, author, requestId: batch.id, whenBusy: "followUp" },
			ctx,
		),
	);
	await heard(lead, "Heard.");
	const store = async (ctx: Scope) => ctx.get(Coordinators, {});
	const kept = await board();
	await server(async (ctx) => {
		await (await store(ctx)).clear({ thing }, ctx);
		await (await store(ctx)).put({ thing, workspace: home, board: { ...kept, batch } }, ctx);
	});
	t = await t.restart(context);
	await boardWhen((now) => now.batch === null);
	await batches(lead, 1);
	assert.equal((await entriesWith(lead, "Woken once too often.")).length, 0);
});

it("never comes into a turn: two workers' news waits for its end, in one batch", async () => {
	const one = await model("One is done.");
	const two = await model("Two is done.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "One", brief: "1", model: one }], ["start", { name: "Two", brief: "2", model: two }]),
			waits("typing"),
			"Answered the person.",
			"Heard both.",
		),
	);
	// It is still in the turn that started them when the workers finish.
	await say(lead, "Go");
	await began("typing");
	await boardWhen(({ workers }) => workers.length === 2 && workers.every(({ awaiting }) => !awaiting));
	await pause(1_000);
	const during = await entriesWith(lead, NEWS);
	await go("typing");
	await heard(lead, "Answered the person.");
	assert.equal(during.length, 0, "nothing in the turn");
	await batches(lead, 1);
	const [news] = await entriesWith(lead, NEWS);
	assert.match(news!, /One is done\./);
	assert.match(news!, /Two is done\./);
});

it("tells of a failed worker once", async () => {
	const broken = await model(`${callAnswer("codemode", {}).replace(/ .*$/s, "")} nonsense`);
	const lead = await coordinator(
		await model(calls(["start", { name: "Broken", brief: "Break.", model: broken }]), "Handed out.", "Saw it."),
	);
	await say(lead, "Go");
	await batches(lead, 1);
	assert.match((await entriesWith(lead, NEWS))[0]!, /failed · .*Broken/);
});

it("wakes again for the answer to a follow-up, however long", async () => {
	const worker = await model("First answer.", "Second answer.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Asked twice", brief: "Go.", model: worker }]),
			"Handed out.",
			callAnswer("codemode", {
				code: `const { workers } = await tools.ronsanzone__projects__coordinator__list({}); await tools.ronsanzone__projects__coordinator__tell({ session: workers[0].session, message: "And the logout?" + " It must work too.".repeat(50) }); return JSON.stringify(await tools.ronsanzone__projects__coordinator__report({ session: workers[0].session }));`,
			}),
			"Asked on.",
			"All done.",
		),
	);
	await say(lead, "Go");
	await batches(lead, 2);
	assert.match((await entriesWith(lead, NEWS))[1]!, /Second answer\./);
	const [worked] = (await board()).workers;
	assert.equal((await entriesWith(worked!.session, "And the logout?")).length, 1);
});

it("delivers long messages once each, and still hears of the worker", async () => {
	const worker = await model("First answer.", "Second answer.", "Third answer.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Asked at length", brief: "Go.", model: worker }]),
			"Handed out.",
			// Two that differ only at their end, in one script.
			callAnswer("codemode", {
				code: `const { workers: [{ session }] } = await tools.ronsanzone__projects__coordinator__list({}); for (const end of ["END-ONE", "END-TWO"]) await tools.ronsanzone__projects__coordinator__tell({ session, message: "All of it matters. ".repeat(300) + end }); return "told";`,
			}),
			"Asked on.",
			"Heard it.",
			"Heard the rest.",
		),
	);
	await say(lead, "Go");
	await heard(lead, "Asked on.");
	const [worked] = (await boardWhen(({ workers }) => workers[0]?.outgoing.length === 0)).workers;
	await heard(lead, "Third answer.");
	await pause(1_000);
	for (const end of ["END-ONE", "END-TWO"]) assert.equal((await entriesWith(worked!.session, end)).length, 1, end);
});

it("sends a long message left in the queue, once, also after a crash before its record", async () => {
	const worker = await model("First answer.", "Second answer.", "Told once too often.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Left waiting", brief: "Go.", model: worker }]),
			"Handed out.",
			"Heard it.",
			"Heard the rest.",
		),
	);
	await say(lead, "Go");
	await heard(lead, "Heard it.");
	const text = `${"All of it matters. ".repeat(300)}LEFT-BEHIND`;
	// The id as earlier versions stored it: the call's whole arguments.
	const message = { id: `tell:7:${JSON.stringify({ session: "worker", message: text })}`, text };
	const { session } = (await board()).workers[0]!;
	const queue = () =>
		server(async (ctx) => (await ctx.get(Coordinators, {})).queue({ thing, session, message, now: Date.now() }, ctx));
	const sent = () => boardWhen(({ workers }) => workers[0]?.outgoing.length === 0);
	await queue();
	await sent();
	await heard(lead, "Second answer.");
	// Back in the queue, as if the server had gone before it wrote down that it was sent.
	await queue();
	t = await t.restart(context);
	await sent();
	await pause(1_000);
	assert.equal((await entriesWith(session, "LEFT-BEHIND")).length, 1);
	assert.equal((await entriesWith(session, "Told once too often.")).length, 0);
});

it("still hears of the others when one worker can't be reached", async () => {
	const stuck = await model("Stuck is done.");
	const other = await model(waits("go"), "Other is done.");
	const lead = await coordinator(
		await model(
			calls(
				["start", { name: "Stuck", brief: "1", model: stuck }],
				["start", { name: "Other", brief: "2", model: other }],
			),
			"Handed out.",
			"Heard one.",
			"Heard the other.",
		),
	);
	await say(lead, "Go");
	await began("go");
	await heard(lead, "Heard one.");
	const { session } = (await board()).workers.find(({ name }) => name === "Stuck")!;
	// A session refuses an empty text, however often it is sent.
	const message = { id: "refused", text: "" };
	await server(async (ctx) =>
		(await ctx.get(Coordinators, {})).queue({ thing, session, message, now: Date.now() }, ctx),
	);
	await go("go");
	await batches(lead, 2);
	assert.match((await entriesWith(lead, NEWS))[1]!, /Other is done\./);
});

it("holds the limit, and takes no other session's word", async () => {
	const slow = await model(waits("go"), "Done.");
	const start = (name: string) => ["start", { name, brief: name, model: slow }] as const;
	const lead = await coordinator(
		await model(callAnswer("codemode", { code: twoAtOnce(start("A")[1], start("B")[1]) }), "Handed out.", "Heard."),
		1,
	);
	await say(lead, "Go");
	await heard(lead, "Handed out.");
	assert.equal((await board()).workers.length, 1);
	assert.ok(
		(await entriesWith(lead, "1 workers are at work, the limit: save this as its goal's next step")).length > 0,
		"refused, with where to keep the work",
	);

	const other = await server(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = { model: await model(calls(start("C")), "Tried.") };
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: home, name: "Other", input, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
	await say(other, "Go");
	await heard(other, "Tried.");
	assert.ok((await entriesWith(other, "REFUSED")).length > 0);
	assert.equal((await board()).workers.length, 1);
	await go("go");
	await batches(lead, 1);
});

it("stays quiet once a person stopped the coordinator, until they write to it again", async () => {
	const worker = await model("Finished meanwhile.");
	const lead = await coordinator(
		await model(calls(["start", { name: "Quick", brief: "Go.", model: worker }]), waits("never"), "Back.", "Heard."),
	);
	await say(lead, "Go");
	await began("never");
	await asOwner(async (ctx) => withTicks(await conversation(lead, ctx), "stop")!.abort(ctx));
	await boardWhen(({ workers }) => workers[0]?.news.length === 1);
	await batches(lead, 0);
	await say(lead, "Go on");
	await batches(lead, 1);
});

it("keeps a goal through its workers, reminds once, and refuses to close what still works", async () => {
	const worker = await model("The slice works.");
	const lead = await coordinator(
		await model(
			calls(
				["start", { name: "Slice", brief: "Go.", goal: "themes", model: worker }],
				[
					"goal",
					{ id: "themes", title: "Themes switch", done: "A person can switch themes", next: "Split the palettes" },
				],
				["start", { name: "Slice", brief: "Go.", goal: "themes", model: worker }],
				["goal", { id: "themes", state: "done", result: "They switch" }],
				["goal", { id: "themes", state: "waiting" }],
			),
			"Handed out.",
			"Heard it.",
			"Reminded.",
			"Woken once too often.",
		),
	);
	await say(lead, "Themes please");
	await heard(lead, "Handed out.");
	for (const why of ["no goal themes: make it", "still works on themes", "waiting needs ask"])
		assert.ok((await entriesWith(lead, why)).length > 0, why);
	await batches(lead, 1);
	assert.match((await entriesWith(lead, NEWS))[0]!, /done means .*A person can switch themes.*Split the palettes/);
	await heard(lead, "Reminded.");
	await pause(3_000);
	assert.equal((await entriesWith(lead, "Nothing moves on this goal")).length, 1, "one reminder");
	assert.equal((await entriesWith(lead, "Woken once too often.")).length, 0);
	assert.ok((await entriesWith(lead, "The project as the server has it now")).length > 0, "it sees the state");
	const [worked] = (await board()).workers;
	assert.match((await entriesWith(worked!.session, "Done means: A person can switch themes"))[0]!, /Themes switch/);
	assert.equal((await entriesWith(worked!.session, "The project as the server has it now")).length, 0);
});

it("has the coordinator check on a worker that hangs", async () => {
	process.env.LOCAL_PROJECTS_CHECK_MS = "3000";
	try {
		const worker = await model(waits("never"));
		const lead = await coordinator(
			await model(
				calls(
					["goal", { id: "login", title: "Login works", done: "Its test passes" }],
					["start", { name: "Fixer", brief: "Go.", goal: "login", model: worker }],
				),
				"Handed out.",
				"Looked at it.",
			),
		);
		await say(lead, "Go");
		await began("never");
		await heard(lead, "Looked at it.");
		const [check] = await entriesWith(lead, "Check on work that has gone quiet");
		assert.match(check!, /Fixer/);
		assert.equal((await board()).workers[0]?.awaiting, true, "it still counts as at work");
	} finally {
		delete process.env.LOCAL_PROJECTS_CHECK_MS;
		await go("never");
	}
});

it("asks the person with a question card, and takes the goal back once they answered", async () => {
	const lead = await coordinator(
		await model(
			calls([
				"goal",
				{
					id: "mint",
					title: "A mint theme",
					done: "It is picked",
					state: "waiting",
					ask: "Mint or Everforest?",
					choices: ["Mint", "Everforest"],
				},
			]),
			"Asked.",
			"Mint it is.",
		),
	);
	await say(lead, "Go");
	await heard(lead, "Asked.");
	const { request, state } = (await board()).goals[0]!;
	assert.equal(state, "waiting");
	await asOwner(async (ctx) =>
		(await ctx.get(Request, { request: request as RequestId })).answer!({ answer: { text: "Mint" } }, ctx),
	);
	await heard(lead, "Mint it is.");
	const goal = (await boardWhen(({ goals }) => goals[0]?.state === "active")).goals[0]!;
	assert.deepEqual([goal.ask, goal.request], ["", ""]);
});

it("starts what a person pressed, as their words, and remembers what they dismissed", async () => {
	const lead = await coordinator(
		await model(
			calls([
				"offer",
				{
					offers: [
						{ title: "Session shortcuts", why: "Small and useful" },
						{ title: "Density", why: "Asked twice" },
					],
				},
			]),
			"Offered.",
			"Starting.",
		),
	);
	await say(lead, "Go");
	await heard(lead, "Offered.");
	const [first, second] = (await board()).offers;
	const press = (fn: (kind: Steer, ctx: Scope) => Promise<unknown>) =>
		asOwner(async (ctx) =>
			fn(withTicks(await ctx.get(CoordinatorKind.contract, { workspace: home, thing }), "steer")!, ctx),
		);
	await press((kind, ctx) => kind.dismissOffers({ ids: [second!.id] }, ctx));
	await press((kind, ctx) => kind.takeOffers({ ids: [first!.id, second!.id] }, ctx));
	await heard(lead, "Starting.");
	const [said] = await entriesWith(lead, "Start what you suggested");
	assert.match(said!, /"kind":"person"/);
	assert.doesNotMatch(said!, /Density/);
	assert.deepEqual(
		(await board()).offers.map(({ state }) => state),
		["started", "dismissed"],
	);
});

it("shows a worker's note until it reports, and takes one from nobody else", async () => {
	const worker = await model(calls(["note", { text: "Mapping the palettes" }]), waits("go"), "Done.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Mapper", brief: "Map.", model: worker }], ["note", { text: "Not a worker" }]),
			"Handed out.",
			"Heard.",
		),
	);
	await say(lead, "Go");
	await boardWhen(({ workers }) => workers[0]?.note === "Mapping the palettes");
	await heard(lead, "Handed out.");
	assert.equal((await entriesWith(lead, "Only a worker of this project")).length > 0, true);
	await go("go");
	await boardWhen(({ workers }) => workers[0]?.awaiting === false && workers[0].note === "");
});

it("takes over a coordinator of version 0.1.0 with its workers, and gives it today's rules", async () => {
	await serveEarlier("0.1.0");
	const worker = await model(waits("go"), "Built it.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Builder", brief: "Build.", model: worker }]),
			"Handed out.",
			calls(["goal", { id: "themes", title: "Themes switch", done: "They do" }]),
			"Heard it.",
		),
	);
	await say(lead, "Go");
	await began("go");
	await heard(lead, "Handed out.");
	const before = await board();
	await upgrade();
	// Long enough for a wake-up nobody asked for to show.
	await pause(3000);
	const after = await board();
	assert.equal(after.workers[0]?.session, before.workers[0]?.session);
	assert.deepEqual([after.goals, after.offers, after.aim], [[], [], ""]);
	await go("go");
	await batches(lead, 1);
	await boardWhen(({ goals }) => goals.length === 1);
	assert.ok((await entriesWith(lead, "and you stay free to talk")).length > 0, "today's rules");
});

it("a worker at work reads what it is told in the turn under way, and answers once", async () => {
	const T = "ronsanzone__projects__coordinator__";
	const worker = await model(waits("work"), "Done, with the change.", "A turn too many.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Changed at work", brief: "Go.", model: worker }]),
			"Handed out.",
			callAnswer("codemode", {
				code: `const { workers: [{ session }] } = await tools.${T}list({}); await tools.${T}tell({ session, message: "No test copy." }); return "told";`,
			}),
			"Told it.",
			"Heard it.",
		),
	);
	await say(lead, "Go");
	await began("work");
	await heard(lead, "Handed out.");
	await say(lead, "Tell it: no test copy");
	await heard(lead, "Told it.");
	await go("work");
	await heard(lead, "Heard it.");
	await batches(lead, 1);
	const { session } = (await board()).workers[0]!;
	assert.equal((await entriesWith(session, "No test copy.")).length, 1);
	assert.equal((await entriesWith(session, "A turn too many.")).length, 0);
	assert.equal((await board()).workers[0]?.awaiting, false);
});

it("brings every answer of a worker told something while it worked, the first while it works on", async () => {
	const worker = await model(waits("one"), "First answer.", waits("two"), "Second answer.");
	const T = "ronsanzone__projects__coordinator__";
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Told at work", brief: "Go.", model: worker }]),
			"Handed out.",
			"Heard the first.",
			callAnswer("codemode", {
				code: `const { workers: [{ session }] } = await tools.${T}list({}); return JSON.stringify([await tools.${T}report({ session }), await tools.${T}report({ session, last: 2 })]);`,
			}),
			"Heard the second.",
			"Woken once too often.",
		),
	);
	try {
		await say(lead, "Go");
		await began("one");
		await heard(lead, "Handed out.");
		// It reads this after its turn: its first answer ends that turn, and the next begins at once.
		await say((await board()).workers[0]!.session, "And the logout?", "followUp");
		await go("one");
		await began("two");
		await heard(lead, "Heard the first.");
		const [first] = await entriesWith(lead, NEWS);
		assert.match(first!, /- finished · .*Told at work.*First answer\..* · at work again/);
		assert.equal((await board()).workers[0]?.awaiting, true, "it still counts as at work");
		await go("two");
		await heard(lead, "Heard the second.");
		await batches(lead, 2);
		assert.match(
			(await entriesWith(lead, NEWS))[1]!,
			/- finished, answering the person · .*Told at work.*Second answer\./,
		);
		assert.equal((await board()).workers[0]?.awaiting, false);
		const [read] = await entriesWith(lead, "Answer 1 of 2");
		assert.match(read!, /Second answer\..*Answer 1 of 2:.*First answer\..*Answer 2 of 2:.*Second answer\./);
		assert.equal((await entriesWith(lead, "Woken once too often.")).length, 0);
	} finally {
		await go("one");
		await go("two");
	}
});

it("brings both answers when a worker told something while it worked gave them between two looks", async () => {
	const worker = await model(waits("go"), "First answer.", "Second answer.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Told at work", brief: "Go.", model: worker }]),
			"Handed out.",
			"Heard it.",
			"Heard it.",
		),
	);
	await say(lead, "Go");
	await began("go");
	await heard(lead, "Handed out.");
	await say((await board()).workers[0]!.session, "And the logout?", "followUp");
	await go("go");
	// Both taken in, batched and sent, in one batch or in two, as the looks fell.
	await boardWhen(
		({ workers, batch }) =>
			workers[0]?.last?.said === "Second answer." && workers[0].news.length === 0 && batch === null,
	);
	await heard(lead, "Heard it.");
	await pause(1_500);
	const news = (await entriesWith(lead, NEWS)).join("\n");
	// Each answer's words reached the coordinator, the first before the second, and neither twice.
	assert.match(news, /finished \\"First answer\.\\"|: \\"First answer\.\\"/, "the first answer");
	assert.match(
		news,
		/finished(, answering the person)? \\"Second answer\.\\"|: \\"Second answer\.\\"/,
		"the second answer",
	);
	assert.deepEqual(
		[...news.matchAll(/(First|Second) answer\.\\"/g)].map(([, which]) => which),
		["First", "Second"],
		"each once in what the coordinator reads, in order",
	);
	assert.equal((await board()).workers[0]?.awaiting, false);
});

it("counts a worker at work on a run a person started against the limit, and hears of that run", async () => {
	const first = await model("First is done.", waits("person"), "Answered the person.", waits("quiet"), "");
	const second = ["start", { name: "Second", brief: "2", model: await model("Second is done.") }] as const;
	const lead = await coordinator(
		await model(
			calls(["start", { name: "First", brief: "1", model: first }]),
			"Handed out.",
			"Heard the first.",
			calls(second),
			"Tried.",
			calls(second),
			"Started the second.",
			"Heard the second.",
		),
		1,
	);
	try {
		await say(lead, "Go");
		await heard(lead, "Heard the first.");
		const { session } = (await board()).workers[0]!;
		// The person goes on with the worker themselves: nothing the coordinator handed out.
		await say(session, "One more thing");
		await began("person");
		await say(lead, "Start the second");
		await heard(lead, "Tried.");
		assert.ok((await entriesWith(lead, "REFUSED 1 workers are at work, the limit")).length > 0, "refused");
		assert.equal((await board()).workers.length, 1);
		// What the coordinator sees says the same as the limit.
		const [busy] = (await boardWhen(({ workers }) => workers[0]?.awaiting === true)).workers;
		assert.ok(busy!.startedAt > busy!.last!.at, "at work since the person's message");
		await go("person");
		await heard(lead, "Heard the second.");
		// Marked as what came of the person's own message to the worker, not of the coordinator's.
		assert.match((await entriesWith(lead, NEWS))[0]!, /- finished · .*First.*First is done\./);
		assert.match(
			(await entriesWith(lead, NEWS))[1]!,
			/- finished, answering the person · .*First.*Answered the person\./,
		);
		assert.deepEqual(
			(await board()).workers.map(({ name, awaiting }) => [name, awaiting]),
			[
				["First", false],
				["Second", false],
			],
		);
		// A run of the person's that ends without a word: nothing to tell, and its place is free again all the same.
		await say(session, "Once more, and say nothing");
		await began("quiet");
		await boardWhen(({ workers }) => workers[0]?.awaiting === true);
		await go("quiet");
		const rests = await boardWhen(({ workers }) => workers[0]?.awaiting === false);
		assert.deepEqual([rests.workers[0]?.news, rests.workers[0]?.last?.said], [[], "Answered the person."]);
		await batches(lead, 3);
	} finally {
		await go("person");
		await go("quiet");
	}
});

it("makes the coordinator a new session when a person deleted its own, which takes over with the news that waited", async () => {
	const worker = await model(waits("go"), "Built it.");
	const lead = await coordinator(
		await model(
			calls(
				["goal", { id: "build", title: "It is built", done: "It runs" }],
				["start", { name: "Builder", brief: "Build.", goal: "build", model: worker }],
			),
			"Handed out.",
			// The new session's turn: it has the tools now.
			calls(["goal", { id: "build", state: "done", result: "It runs" }]),
			"Took over.",
			"Woken once too often.",
		),
	);
	try {
		await say(lead, "Go");
		await began("go");
		await heard(lead, "Handed out.");
		await remove(lead);
		const next = (await boardWhen(({ coordinator }) => coordinator !== lead)).coordinator!;
		// Many looks later there is still that one.
		await pause(1_500);
		assert.equal((await board()).coordinator, next);
		assert.deepEqual(await sessionsNamed("Coordinator"), [next]);
		assert.equal((await entriesWith(next, NEWS)).length, 0, "nothing to tell it yet: not woken");
		await go("go");
		await heard(next, "Took over.");
		const [news] = await entriesWith(next, NEWS);
		assert.match(news!, /You are a new coordinator session: the one before was deleted.*- finished · .*Built it\./);
		assert.ok((await entriesWith(next, "and you stay free to talk")).length > 0, "it has the rules");
		assert.ok((await entriesWith(next, "The project as the server has it now")).length > 0, "and the state");
		assert.equal((await board()).goals[0]?.state, "done", "the tools are the new session's");
		await batches(next, 1);
		assert.equal((await entriesWith(next, "Woken once too often.")).length, 0);
		assert.equal((await board()).takeover, "none");
	} finally {
		await go("go");
	}
});

it("gives a goal back whose question the coordinator withdrew and never asked anew", async () => {
	process.env.LOCAL_PROJECTS_WITHDRAWN_MS = "1500";
	try {
		const ask = "Mint or Everforest?";
		const lead = await coordinator(
			await model(
				calls([
					"goal",
					{
						id: "mint",
						title: "A mint theme",
						done: "It is picked",
						state: "waiting",
						ask,
						choices: ["Mint", "Everforest"],
					},
				]),
				"Asked.",
				// With Pi's own tool, past the goal: the card is gone, and the goal knows nothing of it.
				callAnswer("codemode", {
					code: `const { rows } = await tools.pi__things__workspace__requests({}); await tools.pi__things__workspace__withdraw({ request: rows[0].request }); return "withdrawn";`,
				}),
				"Withdrew it.",
			),
		);
		await say(lead, "Go");
		await heard(lead, "Asked.");
		await say(lead, "Never mind the question");
		await heard(lead, "Withdrew it.");
		// The goal tool withdraws a card just before it saves the new one: a goal changed a moment ago is left alone.
		assert.equal((await board()).goals[0]?.state, "waiting");
		const [goal] = (await boardWhen(({ goals }) => goals[0]?.state === "active")).goals;
		assert.deepEqual(
			[goal?.next, goal?.ask, goal?.request],
			[`Your question was withdrawn before the person answered: ask again if you still need it: ${ask}`, "", ""],
		);
	} finally {
		delete process.env.LOCAL_PROJECTS_WITHDRAWN_MS;
	}
});

it("has the new coordinator session ask again what the person had not answered the deleted one", async () => {
	const ask = "Mint or Everforest? I recommend Mint.";
	const waiting = { id: "mint", title: "A mint theme", done: "It is picked", next: "Map the palette" };
	const lead = await coordinator(
		await model(
			calls(
				["goal", waiting],
				["goal", { id: "mint", state: "waiting", ask, choices: ["Mint", "Everforest"] }],
				["goal", { id: "plain", title: "A plain theme", done: "It is there", state: "waiting", ask: "Why?" }],
			),
			"Asked.",
		),
	);
	await say(lead, "Go");
	await heard(lead, "Asked.");
	assert.notEqual((await board()).goals[0]?.request, "");
	// Its questions go with its session: nobody can answer them any more.
	await remove(lead);
	await boardWhen(({ coordinator }) => coordinator !== lead);
	// Several looks later, too.
	await pause(1_000);
	assert.deepEqual(
		(await board()).goals.map(({ id, state, next, ask: asked, request }) => [id, state, next, asked, request]),
		[
			["mint", "active", `Ask the person again, they have not answered: ${ask}`, "", ""],
			["plain", "active", "Ask the person again, they have not answered: Why?", "", ""],
		],
	);
});

it("takes over on the project's model when the one the coordinator was made with is no longer offered", async () => {
	const lead = await coordinator(await model("Hello."));
	const kept = await board();
	const gone = { provider: uuidv7(), model: "retired-1", thinking: "off" };
	await server(async (ctx) => {
		const store = await ctx.get(Coordinators, {});
		await store.clear({ thing }, ctx);
		await store.put({ thing, workspace: home, board: { ...kept, model: gone } }, ctx);
	});
	await remove(lead);
	const next = (await boardWhen(({ coordinator }) => coordinator !== lead)).coordinator!;
	assert.deepEqual(await sessionsNamed("Coordinator"), [next]);
	assert.equal(await rulesOf(next), COORDINATOR_RULES);
});

it("takes the project's model for a new session only where its own is refused as no longer offered", async () => {
	const by = { kind: "person", person: owner.person } as const;
	const choice = await model("Hello.");
	const make = (workspace: WorkspaceId, input: { model: ModelChoice }) =>
		server(async (ctx) =>
			makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace, name: "Tried", input, by }, ctx),
		);
	const refusal = (made: Promise<unknown>) =>
		made.then(
			() => assert.fail("the make was not refused"),
			(error: unknown) => error,
		);
	// As Pi Roam refuses them: a model no provider offers there, and a place that takes no session.
	const retired = { provider: uuidv7(), model: "retired-1", thinking: "off" } as unknown as ModelChoice;
	const gone = await refusal(make(home, { model: retired }));
	const leaf = (await make(home, { model: choice })).workspace;
	const elsewise = await refusal(make(leaf, { model: choice }));
	assert.deepEqual(
		[notOffered(gone), notOffered(elsewise), notOffered(new Error("the store is closed"))],
		[true, false, false],
	);

	const asked: object[] = [];
	const failingOnce = (error: unknown) => async (input: object) => {
		asked.push(input);
		if (asked.length === 1) throw error;
		return "made";
	};
	assert.equal(await madeOn(retired, failingOnce(gone), true), "made");
	assert.deepEqual(asked, [{ model: retired }, {}], "on the project's, where its own is offered no more");
	asked.length = 0;
	// Anything else is the next look's to try again, on the same model: no second make now.
	await assert.rejects(madeOn(choice, failingOnce(elsewise), true), (error: unknown) => error === elsewise);
	assert.deepEqual(asked, [{ model: choice }]);
	asked.length = 0;
	await assert.rejects(madeOn(retired, failingOnce(gone), false), "the first make keeps the model the person chose");
	assert.deepEqual(asked, [{ model: retired }]);
});

it("still looks at the workers while a new coordinator session can't be made, keeps their news, and makes one on the same model once it can", async () => {
	const worker = await model(waits("go"), "Built it.");
	const lead = await coordinator(
		await model(calls(["start", { name: "Builder", brief: "Build.", model: worker }]), "Handed out."),
	);
	const error = console.error;
	const said: string[] = [];
	console.error = (...words: unknown[]) => void said.push(words.map(String).join(" "));
	try {
		await say(lead, "Go");
		await began("go");
		await heard(lead, "Handed out.");
		// A place that takes no session, as a project that lost what a make needs: every take-over fails there.
		const leaf = await server(async (ctx) => {
			const by = { kind: "person", person: owner.person } as const;
			const args = { workspace: home, name: "No place for it", input: {}, by };
			const made = await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx);
			const store = await ctx.get(Coordinators, {});
			const kept = await board();
			await store.clear({ thing }, ctx);
			await store.put({ thing, workspace: made.workspace, board: kept }, ctx);
			return made.workspace;
		});
		await remove(lead);
		await go("go");
		const now = await boardWhen(({ workers }) => workers[0]?.news.length === 1);
		assert.deepEqual(
			[now.coordinator, now.workers[0]?.awaiting, now.workers[0]?.last?.said, now.batch],
			[lead, false, "Built it.", null],
			"taken in, and waiting for a coordinator to tell",
		);
		assert.ok(
			said.some((line) => line.includes(`coordinator ${thing}`)),
			"the failed take-over is said in the log",
		);
		assert.deepEqual(await sessionsNamed("Coordinator"), []);
		assert.ok(leaf);
		// What stood in the way passes: one session is made, and on the model the coordinator was made with.
		await server(async (ctx) => {
			const store = await ctx.get(Coordinators, {});
			const kept = await board();
			await store.clear({ thing }, ctx);
			await store.put({ thing, workspace: home, board: kept }, ctx);
		});
		const taken = await boardWhen(({ coordinator }) => coordinator !== lead);
		const next = taken.coordinator!;
		const runsOn = await asOwner(async (ctx) =>
			until(
				(await ctx.get(ConversationChoice, { session: next, conversation: ROOT_MAIN })).model,
				(choice) => choice !== null,
				within("the new session's model", ctx),
			),
		);
		assert.deepEqual(runsOn, taken.model, "the model the coordinator was made with");
		assert.deepEqual(await sessionsNamed("Coordinator"), [next]);
	} finally {
		console.error = error;
		await go("go");
	}
});

it("leaves an archived coordinator session to the person, and finds a new one a stopped server made before it wrote it down", async () => {
	const worker = await model("Done meanwhile.");
	const lead = await coordinator(
		await model(calls(["start", { name: "Quick", brief: "Go.", model: worker }]), "Handed out.", "Heard it."),
	);
	await say(lead, "Go");
	await heard(lead, "Handed out.");
	await archive(lead, true);
	await boardWhen(({ workers }) => workers[0]?.news.length === 1);
	await pause(1_500);
	assert.equal((await board()).coordinator, lead, "nobody takes its place");
	assert.deepEqual(await sessionsNamed("Coordinator"), []);
	await archive(lead, false);
	await heard(lead, "Heard it.");
	await batches(lead, 1);

	// A session of that name from before (one kept from a coordinator since removed, say), then the board as a server
	// left it that stopped after it marked the take-over, and the session it made after that and never wrote down.
	const named = () =>
		server(async (ctx) => {
			const by = { kind: "plugin", plugin: projectsPlugin.name, name: "Coordinator" } as const;
			const args = { workspace: home, name: "Coordinator", input: {}, by };
			return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
		});
	const mark = async () => {
		const kept = await board();
		await server(async (ctx) => {
			const store = await ctx.get(Coordinators, {});
			await store.clear({ thing }, ctx);
			await store.put({ thing, workspace: home, board: { ...kept, takeover: "making", markedAt: Date.now() } }, ctx);
		});
	};
	const before = await named();
	await pause(5);
	await mark();
	const made = await named();
	await remove(lead);
	const next = (await boardWhen(({ coordinator }) => coordinator !== lead)).coordinator!;
	assert.equal(next, made, "the one made after the mark, not the older one of that name");
	await pause(1_000);
	assert.deepEqual(await sessionsNamed("Coordinator"), [before, made]);

	// Stopped right after the mark, before it made anything: the older one is nobody's to take, and one is made.
	await mark();
	await remove(made);
	const last = (await boardWhen(({ coordinator }) => coordinator !== made)).coordinator!;
	assert.ok(last !== before && last !== made, "a new one");
	assert.deepEqual([(await board()).takeover, (await board()).markedAt], ["unsaid", 0]);
	assert.deepEqual(await sessionsNamed("Coordinator"), [before, last]);
});

it("never takes a session another coordinator's row names for its own", async () => {
	const lead = await coordinator(await model("Hello."));
	const kept = await board();
	// Marked, as after a stop; then a session of the coordinator's name that another coordinator's row names (a project
	// has one coordinator, so only a row left from elsewhere could: it is not this one's to take all the same).
	const other = ids.thing("another", CoordinatorKind);
	const taken = await server(async (ctx) => {
		const store = await ctx.get(Coordinators, {});
		await store.clear({ thing }, ctx);
		await store.put({ thing, workspace: home, board: { ...kept, takeover: "making", markedAt: Date.now() } }, ctx);
		const by = { kind: "plugin", plugin: projectsPlugin.name, name: "Coordinator" } as const;
		const args = { workspace: home, name: "Coordinator", input: {}, by };
		const session = sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace,
		);
		await store.put({ thing: other, workspace: home, board: { ...kept, coordinator: session, workers: [] } }, ctx);
		return session;
	});
	try {
		await remove(lead);
		const next = (await boardWhen(({ coordinator }) => coordinator !== lead)).coordinator!;
		assert.notEqual(next, taken, "one of its own");
		assert.deepEqual((await sessionsNamed("Coordinator")).sort(), [taken, next].sort());
	} finally {
		await server(async (ctx) => (await ctx.get(Coordinators, {})).clear({ thing: other }, ctx));
	}
});

it("goes on with the look when the rules can't be read, and reads them again at the next", async () => {
	const error = console.error;
	const said: string[] = [];
	console.error = (...words: unknown[]) => void said.push(words.map(String).join(" "));
	try {
		const renewed = new Set<SessionId>();
		const lead = "s-lead" as SessionId;
		let tries = 0;
		const renew = async () => {
			tries += 1;
			if (tries < 3) throw new Error("the rules can't be read just now");
		};
		// Resolves, whatever became of the renewal: the workers are looked at after it.
		await renewOnce(lead, renewed, renew);
		await renewOnce(lead, renewed, renew);
		assert.deepEqual([tries, renewed.has(lead), said.length], [2, false, 2], "said in the log, and not written down");
		assert.match(said[0]!, /ronsanzone\.projects: the rules of coordinator session s-lead could not be looked at/);
		await renewOnce(lead, renewed, renew);
		await renewOnce(lead, renewed, renew);
		assert.deepEqual([tries, renewed.has(lead), said.length], [3, true, 2], "once it worked, not again");
	} finally {
		console.error = error;
	}
});

it("takes over from a session deleted before this server looked at it, without a word in the log, and renews the new one's rules", async () => {
	const lead = await coordinator(await model("Hello."));
	const said: string[] = [];
	const error = console.error;
	console.error = (...words: unknown[]) => void said.push(words.map(String).join(" "));
	try {
		const by = { kind: "plugin", plugin: projectsPlugin.name, name: "Coordinator" } as const;
		const session = (name: string) =>
			server(async (ctx) => {
				const args = { workspace: home, name, input: {}, by };
				return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
			});
		// One a stopped server made after it marked the take-over, and gave the rules of then; and one the board names
		// that is gone.
		const markedAt = Date.now();
		const left = await session("Coordinator");
		const gone = sessionOf(await session("Gone"));
		await remove(gone);
		await server(async (ctx) => {
			const input = { text: RULES_V1 };
			const rules = { workspace: left, name: RULES_NAME, input, by };
			await makeThing(await ctx.get(Things, {}), InstructionsKind, rules, ctx);
			const store = await ctx.get(Coordinators, {});
			const kept = await board();
			await store.clear({ thing }, ctx);
			const marked = { ...kept, coordinator: gone, takeover: "making" as const, markedAt };
			await store.put({ thing, workspace: home, board: marked }, ctx);
		});
		const made = sessionOf(left);
		await boardWhen(({ coordinator }) => coordinator === made);
		for (let n = 0; n < 100 && (await rulesOf(made)) !== COORDINATOR_RULES; n++) await pause(50);
		assert.equal(await rulesOf(made), COORDINATOR_RULES, "today's rules");
		assert.notEqual(lead, made);
		assert.deepEqual(
			said.filter((line) => line.includes("ronsanzone.projects")),
			[],
		);
	} finally {
		console.error = error;
	}
});

it("lets go of a worker a person archived or deleted: its place and its goal are free, and the coordinator hears of it once", async () => {
	const hangs = async () => await model(waits("never"));
	const start = async (name: string, goal?: string) =>
		["start", { name, brief: name, ...(goal === undefined ? {} : { goal }), model: await hangs() }] as const;
	/** Tries what a coordinator would with the worker named `name`, and what it can do without it. */
	const without = (name: string, ...then: readonly (readonly [string, JsonValue])[]) =>
		callAnswer("codemode", {
			code: `const T = "ronsanzone__projects__coordinator__"; const { workers } = await tools[T + "list"]({}); const { session } = workers.find((each) => each.name === ${JSON.stringify(name)}); const out = [workers.map((each) => [each.name, each.working, each.away].join(":")).join()]; for (const [tool, args] of [["tell", { session, message: "Go on." }], ["report", { session }], ["stop", { session }], ...${JSON.stringify(then)}]) { try { out.push(await tools[T + tool](args)); } catch (e) { out.push("REFUSED " + tool + ": " + e.message); } } return JSON.stringify(out);`,
		});
	const lead = await coordinator(
		await model(
			calls(
				["goal", { id: "login", title: "Login works", done: "Its test passes" }],
				await start("Shelved", "login"),
				await start("Binned", "login"),
				await start("Refused"),
			),
			"Handed out.",
			without("Shelved", await start("Third")),
			"Went on without it.",
			without("Binned", ["goal", { id: "login", state: "done", result: "It works" }], await start("Fourth")),
			"Closed it.",
			"Woken once too often.",
		),
		2,
	);
	try {
		await say(lead, "Go");
		await heard(lead, "Handed out.");
		assert.ok((await entriesWith(lead, "2 workers are at work, the limit")).length > 0, "the limit holds");
		const [shelved, binned] = (await board()).workers;
		await archive(shelved!.session, true);
		// No longer at work, though its run never ended.
		await boardWhen(({ workers }) => workers[0]?.awaiting === false);
		await heard(lead, "Went on without it.");
		await remove(binned!.session);
		await boardWhen(({ workers }) => workers[1]?.awaiting === false);
		await heard(lead, "Closed it.");
		await batches(lead, 2);
		const [first, second] = await entriesWith(lead, NEWS);
		assert.match(first!, /- archived · .*Shelved/);
		assert.match(second!, /- deleted · .*Binned/);
		for (const why of [
			"REFUSED tell: Shelved is archived",
			"REFUSED report: Shelved is archived",
			"REFUSED stop: Shelved is archived",
			"REFUSED tell: Binned was deleted",
			"Shelved:false:archived,Binned:false:deleted",
			`(${shelved!.session}) · goal login · archived`,
		])
			assert.ok((await entriesWith(lead, why)).length > 0, why);
		const now = await board();
		assert.deepEqual(
			now.workers.map(({ name, awaiting, away }) => [name, awaiting, away]),
			[
				["Shelved", false, "archived"],
				["Binned", false, "deleted"],
				["Third", true, null],
				["Fourth", true, null],
			],
		);
		assert.equal(now.goals[0]?.state, "done");
		assert.equal((await entriesWith(lead, "Woken once too often.")).length, 0);
	} finally {
		await go("never");
	}
});

it("keeps what waits for an archived worker, and takes it back as a worker when a person restores it", async () => {
	const worker = await model("Shelved is done.", "Read it.", "Hello to you.");
	const lead = await coordinator(
		await model(
			calls(["start", { name: "Shelved", brief: "Go.", model: worker }]),
			"Handed out.",
			"Heard it.",
			"Heard it is archived.",
			"Heard it read that.",
			"Heard what it told the person.",
		),
	);
	await say(lead, "Go");
	await heard(lead, "Heard it.");
	const { session } = (await board()).workers[0]!;
	await archive(session, true);
	// At rest and heard: it is let go without a word.
	await boardWhen(({ workers }) => workers[0]?.away === "archived");
	await batches(lead, 1);
	assert.deepEqual((await board()).workers[0]?.news, []);
	// A message that was on its way when the person archived it: the coordinator takes it for sent, so it is told.
	const message = { id: "tell:late", text: "LEFT-QUEUED" };
	await server(async (ctx) =>
		(await ctx.get(Coordinators, {})).queue({ thing, session, message, now: Date.now() }, ctx),
	);
	await heard(lead, "Heard it is archived.");
	const [shelved] = (await board()).workers;
	assert.deepEqual(
		[shelved?.away, shelved?.awaiting, shelved?.outgoing, shelved?.last?.said],
		["archived", false, [message], "Shelved is done."],
	);
	await archive(session, false);
	await heard(lead, "Heard it read that.");
	assert.equal((await entriesWith(session, "LEFT-QUEUED")).length, 1);
	// A run a person starts in it is heard of as any worker's.
	await say(session, "Hello");
	await heard(lead, "Heard what it told the person.");
	await batches(lead, 4);
	assert.match((await entriesWith(lead, NEWS))[1]!, /- archived · .*Shelved.*1 message of yours waits/);
	const [back] = (await board()).workers;
	assert.deepEqual([back?.away, back?.awaiting, back?.outgoing, back?.news], [null, false, [], []]);
});

it("takes over a plan of version 0.3.1: a worker at work, two not heard of yet, one archived long ago, and a message still to send", async () => {
	await serveEarlier("0.3.1");
	const start = (name: string, choice: ModelChoice) => ["start", { name, brief: name, model: choice }] as const;
	const lead = await coordinator(
		await model(
			calls(start("Old", await model("Old is done."))),
			"Handed out the old one.",
			"Heard the old one.",
			calls(
				start("Builder", await model(waits("go"), "Built it.")),
				start("Quick", await model("Quick is done.")),
				start("Shelved", await model("Shelved is done.", "Read it.")),
			),
			waits("never"),
			"Back.",
			"Heard two.",
			"Heard the builder.",
			"Heard the rest.",
		),
	);
	try {
		// A worker that finished, was heard and then archived, as a person tidies up: long before the update.
		await say(lead, "First the old thing");
		await heard(lead, "Heard the old one.");
		await archive((await board()).workers[0]!.session, true);
		await say(lead, "Go");
		await began("never");
		await began("go");
		// Stopped by a person: what the workers come to waits on the board.
		await asOwner(async (ctx) => withTicks(await conversation(lead, ctx), "stop")!.abort(ctx));
		const unheard = (now: Board) => (now.workers as unknown as { unheard: boolean }[]).map((each) => each.unheard);
		const before = await boardWhen((now) => unheard(now).join() === "false,false,true,true");
		const [, , , shelved] = before.workers;
		// Version 0.3.1 sends an archived worker nothing: what is queued for it stays.
		await archive(shelved!.session, true);
		const message = { id: "tell:left", text: "LEFT-QUEUED" };
		await server(async (ctx) =>
			(await ctx.get(CoordinatorsV2, {})).queue({ thing, session: shelved!.session, message, now: Date.now() }, ctx),
		);
		await pause(500);
		assert.equal(await rulesOf(lead), RULES_V031);
		await upgrade();
		await pause(1_000);
		const after = await board();
		const said = ({ kind, said: words }: Board["workers"][number]["news"][number]) => [kind, words];
		assert.deepEqual(
			after.workers.map(({ name, awaiting, news, outgoing, away }) => [
				name,
				awaiting,
				news.map(said),
				outgoing,
				away,
			]),
			[
				// Found archived at the first look, and nothing to say of it.
				["Old", false, [], [], "archived"],
				["Builder", true, [], [], null],
				["Quick", false, [["finished", "Quick is done."]], [], null],
				// At work for good in 0.3.1; today's look finds it archived, and keeps what waits for it.
				[
					"Shelved",
					false,
					[
						["finished", "Shelved is done."],
						["archived", ""],
					],
					[message],
					"archived",
				],
			],
		);
		assert.deepEqual(
			[after.coordinator, after.limit, after.batch, after.model, after.takeover],
			[lead, before.limit, null, null, "none"],
		);
		// A holder built against version 2 of the kind, as a page open since before, reads the plan as it was then.
		const held = await asOwner(async (ctx) =>
			until(
				withTicks(await ctx.get(CoordinatorKindV2.contract, { workspace: home, thing }), "read")!.plan,
				() => true,
				ctx,
			),
		);
		assert.deepEqual(
			held.workers.map(({ name, awaiting, unheard }) => [name, awaiting, unheard]),
			[
				["Old", false, false],
				["Builder", true, false],
				["Quick", false, true],
				["Shelved", false, true],
			],
		);
		// It had the rules of 0.3.1 word for word: today's took their place.
		for (let n = 0; n < 100 && (await rulesOf(lead)) !== COORDINATOR_RULES; n++) await pause(50);
		assert.equal(await rulesOf(lead), COORDINATOR_RULES, "today's rules");
		await say(lead, "Go on");
		await heard(lead, "Heard two.");
		const [, news] = await entriesWith(lead, NEWS);
		assert.match(news!, /Worker news \(2\)/);
		assert.doesNotMatch(news!, /Old/, "no word of the one archived long ago");
		assert.match(news!, /- finished · .*Quick is done\./);
		assert.match(
			news!,
			/- archived · .*2 since you last heard, oldest first: finished .*Shelved is done\..*1 message of yours waits/,
		);
		await go("go");
		await heard(lead, "Heard the builder.");
		await archive(shelved!.session, false);
		await heard(lead, "Heard the rest.");
		assert.equal((await entriesWith(shelved!.session, "LEFT-QUEUED")).length, 1);
		await batches(lead, 4);
	} finally {
		await go("never");
	}
});

/** The words of the coordinator rules `session` has as its instructions. */
const rulesOf = (session: SessionId) =>
	server(async (ctx) => {
		const workspace = session as string as WorkspaceId;
		const listed = await (await ctx.get(ThingsList, { workspace, kind: InstructionsKind.name, from: "" })).list.watch(
			ctx,
		);
		const row = listed.value.rows.find((each) => each.name === RULES_NAME);
		await listed.stop();
		const rules = await ctx.get(InstructionsKind.contract, { workspace, thing: idOf(InstructionsKind, row!)! });
		return until(withTicks(rules, "edit")!.text, () => true, ctx);
	});

/** The live sessions right below the project that are named `name`. */
const sessionsNamed = (name: string) =>
	asOwner(async (ctx) => {
		const children = await (await ctx.get(Workspace, { workspace: home })).children.watch(ctx);
		const { rows } = children.value;
		await children.stop();
		return rows.filter((row) => row.kind === SessionWorkspace.name && row.name === name).map((row) => row.workspace);
	});

/** Deletes session `session` as a person does. */
const remove = (session: SessionId) =>
	asOwner(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace: home }), "move")!.removeWorkspace(
			{ workspace: session as string as WorkspaceId },
			ctx,
		);
	});

/** Archives session `session` as a person does, or restores it. */
const archive = (session: SessionId, archived: boolean) =>
	asOwner(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace: home }), "move")!.archiveWorkspace(
			{ workspace: session as string as WorkspaceId, archived },
			ctx,
		);
	});

type Steer = {
	takeOffers(args: { ids: string[] }, ctx: Scope): Promise<unknown>;
	dismissOffers(args: { ids: string[] }, ctx: Scope): Promise<unknown>;
};

function twoAtOnce(a: JsonValue, b: JsonValue): string {
	const start = "tools.ronsanzone__projects__coordinator__start";
	return `return JSON.stringify((await Promise.allSettled([${start}(${JSON.stringify(a)}), ${start}(${JSON.stringify(b)})])).map((r) => r.status === "fulfilled" ? r.value : r.reason.message));`;
}
