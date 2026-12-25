// Routines on a real server with real session workers and scripted models.
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import type { Access } from "@earendil-works/pi-roam/v1/web";
import { type Routine, type RoutineId, RoutineKind } from "../contract.ts";
import { Routines } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
process.env.RONSANZONE_WAKE_TICK_MS = "100";

let t: TestServer;
let folder: string;
let owner: PagePerson;
let home: WorkspaceId;

type Scope = Parameters<Parameters<TestServer["host"]["root"]>[0]>[0];
const server = <T>(fn: (ctx: Scope) => Promise<T>) => t.host.root(fn, context);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "wake-")));
	// A copy without node_modules: the Pi Roam in there holds plugins of its own, and none may lie inside another.
	for (const name of await readdir(ROOT)) {
		if (/\.(tsx?|json|css)$/.test(name)) await cp(join(ROOT, name), join(folder, "plugin", name));
	}
	t = await testServer({ plugins: [join(folder, "plugin"), TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	home = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
});
afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

const by = () => ({ kind: "person", person: owner.person }) as const;
/** A session on a model that says `script`, an answer a request. */
async function session(...script: string[]): Promise<WorkspaceId> {
	const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
	const model: ModelChoice = { provider, model: ids.model("faux-1"), thinking: "off" };
	return server(
		async (ctx) =>
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{ workspace: home, name: "Bot", input: { model }, by: by() },
					ctx,
				)
			).workspace,
	);
}
const routine = (workspace: WorkspaceId, instruction = "Write the brief."): Promise<RoutineId> =>
	server(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					RoutineKind,
					{
						workspace,
						name: "Morning brief",
						input: { instruction, schedule: { kind: "every", minutes: 60 } },
						by: by(),
					},
					ctx,
				)
			).thing,
	);
const read = (thing: RoutineId): Promise<Routine> =>
	server(
		async (ctx) => (await (await ctx.get(Routines, {})).all({}, ctx)).find((row) => row.thing === thing)!.routine,
	);
/** Stores `over` in the routine, as time passing would. */
const put = (thing: RoutineId, over: Partial<Routine>) =>
	server(async (ctx) => {
		const store = await ctx.get(Routines, {});
		const row = (await store.all({}, ctx)).find((each) => each.thing === thing)!;
		await store.clear({ thing }, ctx);
		await store.put({ ...row, routine: { ...row.routine, ...over } }, ctx);
	});
async function when(thing: RoutineId, is: (routine: Routine) => boolean): Promise<Routine> {
	for (let n = 0; n < 400; n++) {
		const now = await read(thing);
		if (is(now)) return now;
		await pause(50);
	}
	const seen = await server(async (ctx) => {
		const { workspace } = (await (await ctx.get(Routines, {})).all({}, ctx)).find((row) => row.thing === thing)!;
		return (await ctx.get(Things, {})).factsOf({ rows: [workspace] }, ctx);
	});
	throw new Error(`the routine never came to it: ${JSON.stringify(await read(thing))} ${JSON.stringify(seen)}`);
}
const asOwner = async <T>(fn: (ctx: Scope) => Promise<T>): Promise<T> =>
	(await t.client(owner, context)).root(fn as never, context) as Promise<T>;
const conversation = (of: SessionId, ctx: Scope) =>
	ctx.get(AgentConversation, { session: of, conversation: ROOT_MAIN });
type Editing = Pick<Access<typeof RoutineKind.contract, "edit">, "setPaused" | "runNow">;
const entriesWith = (workspace: WorkspaceId, text: string) =>
	asOwner(async (ctx) => {
		const read = withTicks(await conversation(sessionOf(workspace), ctx), "read")!;
		const { items } = await read.entries({ limit: 100, order: "ascending" }, ctx);
		return (items as unknown[]).map((entry) => JSON.stringify(entry)).filter((entry) => entry.includes(text));
	});
const say = (workspace: WorkspaceId, text: string) =>
	asOwner(async (ctx) => {
		const send = withTicks(await conversation(sessionOf(workspace), ctx), "send")!;
		await send.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
const heard = (workspace: WorkspaceId, text: string) =>
	asOwner(async (ctx) => {
		const read = withTicks(await conversation(sessionOf(workspace), ctx), "read")!;
		await until(read.view, (view) => JSON.stringify(view).includes(text), within(`"${text}"`, ctx));
	});
const calls = (...tools: readonly (readonly [string, JsonValue])[]) =>
	callAnswer("codemode", {
		code: `const out = []; for (const [tool, args] of ${JSON.stringify(tools)}) { try { out.push(await tools["ronsanzone__wake__routine__" + tool](args)); } catch (e) { out.push("REFUSED " + e.message); } } return JSON.stringify(out);`,
	});

it("wakes the session once when it is due, and keeps the answer", async () => {
	const bot = await session("Three meetings today.", "Woken once too often.");
	const thing = await routine(bot);
	await put(thing, { next: Date.now() - 1_000 });
	const { history, next } = await when(thing, ({ history }) => history.length === 1);
	assert.equal(history[0]?.state, "done");
	assert.equal(history[0]?.said, "Three meetings today.");
	assert.ok(next! > Date.now() + 59 * 60_000, "an hour on");
	await pause(1_000);
	assert.equal((await entriesWith(bot, 'Routine \\"Morning brief\\"')).length, 1);
});

it("runs what came due while the server was down, once, also after a crash before the send", async () => {
	const bot = await session("Back again.", "Woken once too often.");
	const thing = await routine(bot);
	// Stored as due and not sent: where a crash leaves it.
	const now = Date.now();
	await put(thing, {
		next: now + 3_600_000,
		running: { id: "crashed", due: now, at: now, sent: null, manual: false, state: "sending", said: "", ended: null },
	});
	t = await t.restart(context);
	const { history } = await when(thing, ({ history }) => history.length === 1);
	assert.equal(history[0]?.id, "crashed");
	assert.equal(history[0]?.state, "done");
	t = await t.restart(context);
	await pause(1_500);
	assert.equal((await entriesWith(bot, 'Routine \\"Morning brief\\"')).length, 1);
});

it("runs nothing while it is off, and by hand beside its schedule", async () => {
	const bot = await session("By hand.");
	const thing = await routine(bot);
	const edit = <T>(fn: (ref: Editing, ctx: Scope) => Promise<T>) =>
		asOwner(async (ctx) =>
			fn(withTicks(await ctx.get(RoutineKind.contract, { workspace: bot, thing }), "edit")!, ctx),
		);
	await edit((ref, ctx) => ref.setPaused({ paused: true }, ctx));
	assert.equal((await read(thing)).next, null);
	await edit((ref, ctx) => ref.runNow({}, ctx));
	const { history } = await when(thing, ({ history }) => history.length === 1);
	assert.deepEqual([history[0]?.manual, history[0]?.said], [true, "By hand."]);
	await edit((ref, ctx) => ref.setPaused({ paused: false }, ctx));
	assert.ok((await read(thing)).next! > Date.now());
});

it("lets the agent make, change and read its routines, and refuses a time there is none of", async () => {
	const monday = { kind: "days", days: ["mon"], time: "08:00", zone: "America/Los_Angeles" };
	const bot = await session(
		calls(
			["make", { name: "Morning brief", instruction: "Write it.", schedule: monday }],
			["make", { name: "Bad", instruction: "Never.", schedule: { kind: "once", at: "2020-01-01T08:00" } }],
		),
		"Set up.",
		callAnswer("codemode", {
			code: `const r = "ronsanzone__wake__routine__"; const [{ routine }] = (await tools[r + "list"]({})).routines;
				await tools[r + "change"]({ routine, schedule: { kind: "every", minutes: 30 } });
				const { saved } = await tools[r + "change"]({ routine, paused: true });
				return "NOW " + saved.instruction + " " + saved.schedule + " " + saved.paused + " " + saved.next;`,
		}),
		"Changed.",
	);
	await say(bot, "A brief every Monday at 8.");
	await heard(bot, "Set up.");
	const answer = (await entriesWith(bot, "REFUSED")).at(-1)!;
	assert.match(answer, /has passed already/);
	assert.match(answer, /mon at 08:00 America\/Los_Angeles/);
	assert.match(answer, /Mon \d{4}-\d\d-\d\d 08:00 America\/Los_Angeles/);
	const names = await asOwner(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: bot, kind: RoutineKind.name, from: "" });
		return (await until(things.list, () => true, ctx)).rows.map(({ name }) => name);
	});
	assert.deepEqual(names, ["Morning brief"], "a refused one leaves nothing");
	await say(bot, "Every half hour, and stop it for now.");
	await heard(bot, "Changed.");
	assert.match((await entriesWith(bot, "NOW Write it.")).at(-1)!, /NOW Write it\. every 30 minutes true null/);
});

it("notes a run that failed, and why, and starts the next all the same", async () => {
	// The test's model gives a broken answer until it has given a good one: every run fails.
	const bot = await session(`${callAnswer("codemode", {}).replace(/ .*$/s, "")} nonsense`);
	const thing = await routine(bot);
	await put(thing, { next: Date.now() - 1_000 });
	const { history } = await when(thing, ({ history }) => history.length === 1);
	assert.deepEqual([history[0]?.state, history[0]?.said], ["failed", "model_error"]);
	await put(thing, { next: Date.now() - 1_000 });
	const after = await when(thing, ({ history }) => history.length === 2);
	assert.notEqual(after.history[0]?.id, after.history[1]?.id);
});

it("belongs in a session", async () => {
	await assert.rejects(routine(home), /a routine belongs in a session/);
});
