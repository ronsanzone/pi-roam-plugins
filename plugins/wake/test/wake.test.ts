// Automations on a real server with real session workers and scripted models.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonValue,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { Access } from "@earendil-works/pi-roam/v1/web";
import { BoardKind } from "../board.ts";
import { type ActionGiven, type Automation, type AutomationId, AutomationKind, type MakeGiven } from "../contract.ts";
import { Runner } from "../own.ts";
import { Automations } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
process.env.RONSANZONE_WAKE_TICK_MS = "100";
process.env.RONSANZONE_WAKE_GRACE_MS = "2000";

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
	await holdingModel();
	t = await testServer({ plugins: [join(folder, "plugin"), join(folder, "model")] }, context);
	owner = await machineOwner(t, context);
	home = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
});
afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

/** The test's model provider, but a request for its key while there is a file `hold` takes it and 3 seconds. */
async function holdingModel() {
	await cp(TEST_MODEL_PROVIDER, join(folder, "model"), { recursive: true });
	// So that the test can import its kind.
	await symlink(join(ROOT, "../../node_modules"), join(folder, "node_modules"));
	// Only Pi's own may have its name, or no version.
	const manifest = join(folder, "model", "plugin.json");
	const said = JSON.parse(await readFile(manifest, "utf8"));
	await writeFile(manifest, JSON.stringify({ ...said, name: "test.holding-model", version: "1.0.0" }));
	const contract = join(folder, "model", "contract.ts");
	const kinds = await readFile(contract, "utf8");
	await writeFile(contract, kinds.replace('"pi.test-model-provider"', '"test.holding-model"'));
	const file = join(folder, "model", "server.ts");
	const asked = "authorize: async (_args, ctx) => ({";
	const code = await readFile(file, "utf8");
	assert.ok(code.includes(asked));
	const held = `await rename(${JSON.stringify(join(folder, "hold"))}, ${JSON.stringify(join(folder, "held"))}).then(() => new Promise((done) => setTimeout(done, 3_000)), () => {})`;
	await writeFile(
		file,
		`import { rename } from "node:fs/promises";\n${code.replace(asked, `authorize: async (_args, ctx) => (${held}, {`)}`,
	);
}
const by = () => ({ kind: "person", person: owner.person }) as const;
/** A session on a model that says `script`, an answer a request. */
async function session(...script: string[]): Promise<WorkspaceId> {
	const { FauxModelProvider } = await import(join(folder, "model", "contract.ts"));
	const provider = await server(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					FauxModelProvider,
					{ workspace: home, name: "Faux", input: { script }, by: by() },
					ctx,
				)
			).thing as ModelChoice["provider"],
	);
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
const PROMPT: ActionGiven = { kind: "prompt", prompt: "Write the brief." };
const automation = (
	workspace: WorkspaceId,
	action: ActionGiven = PROMPT,
	more: Partial<MakeGiven> = {},
): Promise<AutomationId> =>
	server(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					AutomationKind,
					{
						workspace,
						name: "Morning brief",
						input: { action, trigger: { kind: "every", seconds: 3600 }, ...more },
						by: by(),
					},
					ctx,
				)
			).thing,
	);
const read = (thing: AutomationId): Promise<Automation> =>
	server(
		async (ctx) => (await (await ctx.get(Automations, {})).all({}, ctx)).find((row) => row.thing === thing)!.routine,
	);
/** Stores `over` in the routine, as time passing would. */
const put = (thing: AutomationId, over: Partial<Automation>) =>
	server(async (ctx) => {
		const store = await ctx.get(Automations, {});
		const row = (await store.all({}, ctx)).find((each) => each.thing === thing)!;
		await store.clear({ thing }, ctx);
		await store.put({ ...row, routine: { ...row.routine, ...over } }, ctx);
	});
async function when(thing: AutomationId, is: (routine: Automation) => boolean): Promise<Automation> {
	for (let n = 0; n < 400; n++) {
		const now = await read(thing);
		if (is(now)) return now;
		await pause(50);
	}
	const seen = await server(async (ctx) => {
		const { workspace } = (await (await ctx.get(Automations, {})).all({}, ctx)).find((row) => row.thing === thing)!;
		return (await ctx.get(Things, {})).factsOf({ rows: [workspace] }, ctx);
	});
	throw new Error(`the automation never came to it: ${JSON.stringify(await read(thing))} ${JSON.stringify(seen)}`);
}
const asOwner = async <T>(fn: (ctx: Scope) => Promise<T>): Promise<T> =>
	(await t.client(owner, context)).root(fn as never, context) as Promise<T>;
const conversation = (of: SessionId, ctx: Scope) =>
	ctx.get(AgentConversation, { session: of, conversation: ROOT_MAIN });
type Editing = Pick<
	Access<typeof AutomationKind.contract, "edit">,
	"setPaused" | "runNow" | "change" | "stop" | "address"
>;
const asEditor = <T>(workspace: WorkspaceId, thing: AutomationId, fn: (ref: Editing, ctx: Scope) => Promise<T>) =>
	asOwner(async (ctx) => fn(withTicks(await ctx.get(AutomationKind.contract, { workspace, thing }), "edit")!, ctx));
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

/** The processes `pid` started, and theirs. */
const workersOf = (pid: number): number[] => {
	const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" })
		.trim()
		.split("\n")
		.map((row) => row.trim().split(/\s+/).map(Number));
	const below = (of: number): number[] =>
		rows.flatMap(([child, parent]) => (parent === of ? [child!, ...below(child!)] : []));
	// Not `ps` itself.
	return below(pid).filter((each) => {
		try {
			return process.kill(each, 0);
		} catch {
			return false;
		}
	});
};

const HOUR = 3_600_000;
const due = (thing: AutomationId) => put(thing, { next: Date.now() - 1_000 });
const runs = (n: number) => (now: Automation) => now.history.length === n;
const script = (code: string): ActionGiven => ({ kind: "code", code });
const appends = (file: string) => `await tools.bash({ command: "echo x >> ${file}" });`;
const lines = async (file: string) => (await readFile(file, "utf8").catch(() => "")).split("\n").filter(Boolean).length;
/** The session's subagents: name, and whether it is put away. */
const subagents = (workspace: WorkspaceId) =>
	server(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
		const thing = idOf(AgentKind, (await until(things.list, () => true, ctx)).rows[0]!)!;
		return asOwner(async (own) => {
			const read = withTicks(await own.get(AgentKind.contract, { workspace, thing }), "read")!;
			const names = async (list: typeof read.subagents) =>
				(await until(list, () => true, own)).rows.map(({ name }) => name);
			return { here: await names(read.subagents), away: await names(read.archivedSubagents) };
		});
	});

describe("a prompt", () => {
	it("wakes the session once when it is due, and keeps its answer", async () => {
		const bot = await session("Three meetings today.", "Woken once too often.");
		const thing = await automation(bot);
		await due(thing);
		const { history, next } = await when(thing, runs(1));
		assert.deepEqual([history[0]?.state, history[0]?.said], ["done", "Three meetings today."]);
		assert.ok(next! > Date.now() + 0.9 * HOUR);
		await pause(700);
		assert.equal((await entriesWith(bot, 'Automation \\"Morning brief\\"')).length, 1);
	});
	it("waits for the session's own work and takes its own answer, not that work's", async () => {
		const bot = await session(callAnswer("bash", { command: "sleep 2" }), "The person's answer.", "The brief.");
		await say(bot, "Do something slow.");
		const thing = await automation(bot);
		await due(thing);
		assert.equal((await when(thing, runs(1))).history[0]?.said, "The brief.");
	});
	it("starts a new agent each time, in one conversation that is put away and not the session's", async () => {
		// The test's model says the second only to one that has heard the first.
		const bot = await session("The brief.", "Not fresh.");
		const thing = await automation(bot, { ...PROMPT, to: "fresh" });
		await due(thing);
		const { history } = await when(thing, runs(1));
		assert.deepEqual([history[0]?.state, history[0]?.said], ["done", "The brief."]);
		await due(thing);
		const now = (await when(thing, runs(2))).history;
		assert.equal(now[0]?.said, "The brief.");
		assert.ok(now[0]!.conversation !== null && now[0]!.conversation === now[1]!.conversation);
		assert.ok(now[0]!.entry! > now[1]!.entry!, "each run has its own place in it");
		assert.equal((await entriesWith(bot, "brief")).length, 0);
		assert.deepEqual(await subagents(bot), { here: [], away: ["Morning brief"] });
	});
	it("is given to a new agent once when the server went down in the middle", async () => {
		const bot = await session(callAnswer("bash", { command: "sleep 2" }), "Done after all.", "Asked twice.");
		const thing = await automation(bot, { ...PROMPT, to: "fresh" });
		await due(thing);
		await when(thing, ({ running }) => running?.conversation != null);
		t = await t.restart(context);
		const { history } = await when(thing, runs(1));
		assert.deepEqual([history[0]?.state, history[0]?.said], ["done", "Done after all."]);
	});
	it("is given once when the server went down in the middle", async () => {
		const bot = await session(callAnswer("bash", { command: "sleep 2" }), "Done after all.", "Woken once too often.");
		const thing = await automation(bot);
		await due(thing);
		await when(thing, ({ running }) => running !== null);
		await pause(1_000);
		t = await t.restart(context);
		assert.equal((await when(thing, runs(1))).history[0]?.said, "Done after all.");
		assert.equal((await entriesWith(bot, 'Automation \\"Morning brief\\"')).length, 1);
	});
});

for (const to of ["own", "fresh"] as const) {
	it(`goes on, repeating nothing, when the server went down as the model signed in: ${to}`, async () => {
		const file = join(folder, "ran");
		const works = callAnswer("bash", { command: `echo x >> ${file}; touch ${join(folder, "hold")}` });
		const bot = await session(works, "Done after all.", "Asked twice.");
		const thing = await automation(bot, to === "fresh" ? { ...PROMPT, to } : PROMPT);
		await due(thing);
		while (!(await readdir(folder)).includes("held")) await pause(20);
		t = await t.restart(context);
		const { history } = await when(thing, runs(1));
		assert.deepEqual([history[0]?.state, history[0]?.said], ["done", "Done after all."]);
		assert.equal(await lines(file), 1);
	});
}

describe("code", () => {
	it("keeps its state, uses the agent's tools, and calls no model", async () => {
		const bot = await session("MODEL");
		const thing = await automation(
			bot,
			script(`const { output } = await tools.bash({ command: "echo 41" }); console.log("saw", output.trim(), "after", state, runs);
				return { state: Number(output) + (state ?? 0) };`),
		);
		await due(thing);
		const first = await when(thing, runs(1));
		assert.deepEqual([first.state, first.history[0]?.said], [41, "saw 41 after null 0"]);
		await due(thing);
		const now = await when(thing, runs(2));
		assert.equal(now.state, 82);
		assert.match(now.history[0]!.said, /saw 41 after 41 1/);
		assert.equal((await entriesWith(bot, "MODEL")).length, 0);
	});
	it("hands a prompt on, once, and ends for good when it says so", async () => {
		const bot = await session("I fixed the build.", "Woken once too often.");
		const thing = await automation(
			bot,
			script(`return { state: "red", done: true, send: { prompt: "The build broke." } };`),
		);
		await due(thing);
		const now = await when(thing, runs(1));
		assert.deepEqual([now.history[0]?.said, now.state, now.next], ["I fixed the build.", "red", null]);
		assert.equal((await entriesWith(bot, "The build broke.")).length, 1);
	});
	it("doesn't hold the agent it hands a prompt to against its own time limit", async () => {
		const bot = await session(callAnswer("bash", { command: "sleep 3" }), "Fixed, slowly.");
		const thing = await automation(bot, script(`return { send: { prompt: "It broke." } };`), { timeout: 2 });
		await due(thing);
		const { history } = await when(thing, runs(1));
		assert.deepEqual([history[0]?.state, history[0]?.said], ["done", "Fixed, slowly."]);
	});
	it("goes on where it was after a crash, repeating nothing", async () => {
		const log = join(folder, "log");
		const bot = await session("no");
		const thing = await automation(
			bot,
			script(
				`${appends(log)} try { await tools.bash({ command: "sleep 3" }); } catch {} ${appends(log)} return { state: "through" };`,
			),
		);
		await due(thing);
		while ((await lines(log)) === 0) await pause(50);
		t = await t.restart(context);
		assert.equal((await when(thing, runs(1))).state, "through");
		assert.equal(await lines(log), 2);
	});
	it("is refused a prompt or a model that can't be", async () => {
		const bot = await session("no");
		const thing = await automation(bot, script(`return { send: { prompt: "x".repeat(20_001) } };`));
		await due(thing);
		assert.match((await when(thing, runs(1))).history[0]!.said, /20000 characters at most: this one has 20001/);
		const model = `{ model: "faux-1", thinking: "ultra" }`;
		const code = script(`return { send: { prompt: "x", to: "fresh", model: ${model} } };`);
		await asEditor(bot, thing, (ref, ctx) => ref.change({ action: code }, ctx));
		await due(thing);
		assert.match((await when(thing, runs(2))).history[0]!.said, /no thinking level ultra/);
	});
	it("says what went wrong, and pauses after five failures", async () => {
		const bot = await session("no");
		const thing = await automation(bot, script(`return { stat: 1 };`));
		await due(thing);
		assert.match((await when(thing, runs(1))).history[0]!.said, /it has no stat/);
		await asEditor(bot, thing, (ref, ctx) => ref.change({ action: script(`throw new Error("no such thing")`) }, ctx));
		for (let n = 2; n <= 6; n++) {
			await due(thing);
			await when(thing, runs(n));
		}
		const now = await read(thing);
		assert.match(now.history[0]!.said, /no such thing/);
		assert.deepEqual([now.paused, now.next, now.why], [true, null, "5 runs failed in a row"]);
		for (let n = 0; n < 100 && (await entriesWith(bot, "wake.trouble")).length === 0; n++) await pause(50);
		assert.match(
			(await entriesWith(bot, "wake.trouble"))[0]!,
			/Paused: 5 runs failed in a row.*no such thing \(line 1\)/,
		);
	});
});

describe("a command", () => {
	it("is stopped by a restart, and not run again", async () => {
		const log = join(folder, "log");
		const bot = await session("no");
		const thing = await automation(bot, { kind: "shell", command: `echo begun; sleep 3; echo x >> ${log}` });
		await due(thing);
		await when(thing, ({ running }) => running?.conversation != null);
		await pause(800);
		t = await t.restart(context);
		const { history } = await when(thing, runs(1));
		assert.equal(history[0]?.state, "failed");
		assert.match(history[0]!.said, /^begun\s+Pi restarted while it ran/);
		await pause(3_000);
		assert.equal(await lines(log), 0);
	});
	it("runs without a model, and says how it ended", async () => {
		const bot = await session("no");
		const thing = await automation(bot, { kind: "shell", command: "echo so far; exit 3" });
		await due(thing);
		const { history } = await when(thing, runs(1));
		assert.equal(history[0]?.state, "failed");
		assert.match(history[0]!.said, /so far\s+Command exited with code 3/);
	});
	it("keeps what it had printed when it is cut off", async () => {
		const bot = await session("no");
		const action = { kind: "shell", command: "echo copied 10 files; sleep 30" } as const;
		const thing = await automation(bot, action, { timeout: 2 });
		await due(thing);
		const [last] = (await when(thing, runs(1))).history;
		assert.equal(last?.state, "failed");
		assert.match(last!.said, /^copied 10 files\s+It took longer than it may\.$/);
	});
	it("is cut off when its time is up, or when it is deleted", async () => {
		const log = join(folder, "log");
		const bot = await session("no");
		const slow = await automation(bot, { kind: "shell", command: `sleep 3; echo x >> ${log}` }, { timeout: 1 });
		await due(slow);
		assert.match((await when(slow, runs(1))).history[0]!.said, /longer than it may/);
		const gone = await automation(bot, { kind: "shell", command: `sleep 3; echo x >> ${log}` });
		await due(gone);
		await when(gone, ({ running }) => running !== null);
		await pause(800);
		await server(async (ctx) => (await ctx.get(Things, {})).remove({ thing: gone }, ctx));
		await pause(3_000);
		assert.equal(await lines(log), 0);
	});
});

it("is stopped by hand, whatever it does", async () => {
	const log = join(folder, "log");
	const bot = await session(callAnswer("bash", { command: `sleep 4; echo x >> ${log}` }), "Never said.");
	const actions: ActionGiven[] = [
		{ kind: "shell", command: `echo begun; touch ${join(folder, "begun")}; sleep 4; echo x >> ${log}` },
		script(`await tools.bash({ command: "sleep 4; echo x >> ${log}" });`),
		{ ...PROMPT, to: "fresh" },
		PROMPT,
	];
	for (const action of actions) {
		const thing = await automation(bot, action);
		await asEditor(bot, thing, (ref, ctx) => ref.runNow({}, ctx));
		await when(thing, ({ running }) => running !== null);
		// The first one waits for the session's worker to start, which may take a while.
		while (!(await readdir(folder)).includes("begun")) await pause(50);
		await pause(1_200);
		await asEditor(bot, thing, (ref, ctx) => ref.stop({}, ctx));
		const { history, failures, running } = await read(thing);
		assert.deepEqual([running, history[0]?.state, failures], [null, "stopped", 0], JSON.stringify(action));
		if (action.kind === "shell") assert.equal(history[0]?.said, "begun");
	}
	await pause(4_000);
	assert.equal(await lines(log), 0);
});

it("is stopped by hand while it is still starting", async () => {
	const log = join(folder, "log");
	const command = `sleep 2; echo x >> ${log}`;
	const actions: ActionGiven[] = [
		{ kind: "shell", command },
		script(`await tools.bash({ command: "${command}" });`),
		{ ...PROMPT, to: "fresh" },
		PROMPT,
		// Its code is over, and the prompt it hands on is what starts.
		script(`return { send: { prompt: "Write it." } };`),
	];
	for (const action of actions) {
		// A session nobody has opened: its worker is yet to start.
		const bot = await session(callAnswer("bash", { command }), "Never said.");
		const thing = await automation(bot, action);
		await asEditor(bot, thing, (ref, ctx) => ref.runNow({}, ctx));
		if (action.kind === "code" && action.code!.includes("send"))
			await when(thing, ({ running }) => running?.send != null);
		await asEditor(bot, thing, (ref, ctx) => ref.stop({}, ctx));
		const { history, running } = await read(thing);
		assert.deepEqual([running, history[0]?.state], [null, "stopped"], JSON.stringify(action));
		await pause(3_000);
		assert.equal(await lines(log), 0, JSON.stringify(action));
	}
});

it("tells the session when a run is given up because its worker never answered", async () => {
	const bot = await session("no");
	const thing = await automation(bot, { kind: "shell", command: "sleep 60" }, { timeout: 3 });
	await put(thing, { failures: 4 });
	await due(thing);
	await when(thing, ({ running }) => running?.conversation != null);
	const workers = workersOf(process.pid);
	assert.ok(workers.length > 0);
	for (const pid of workers) process.kill(pid, "SIGSTOP");
	try {
		const now = await when(thing, runs(1));
		assert.deepEqual([now.paused, now.history[0]?.said], [true, "Its session didn't answer."]);
	} finally {
		for (const pid of workers) process.kill(pid, "SIGCONT");
	}
	for (let n = 0; n < 200 && (await entriesWith(bot, "wake.trouble")).length === 0; n++) await pause(50);
	assert.match((await entriesWith(bot, "wake.trouble"))[0]!, /Paused: 5 runs failed in a row/);
});

it("keeps a job that ended in time, however late the server asks", async () => {
	const bot = await session("no");
	const thing = await automation(bot, script("return;"));
	const send = { prompt: "x", to: { kind: "fresh", model: "faux-1" } };
	await server(async (ctx) => {
		const runner = await ctx.get(Runner, { session: sessionOf(bot) });
		const action = { kind: "code", code: `return { send: ${JSON.stringify(send)} };` } as const;
		const job = { id: "late", automation: thing, name: "Late", action, text: "", input: {} };
		const ended = await runner.finish({ ...job, until: Date.now() + 60_000 }, ctx);
		assert.equal(ended.state, "done");
		for (let n = 0; n < 30; n++)
			assert.deepEqual(await runner.finish({ ...job, until: Date.now() - 1 }, ctx), ended, `${n}`);
	});
});

it("runs nothing while it is off, and by hand beside its schedule", async () => {
	const bot = await session("By hand.");
	const thing = await automation(bot);
	await asEditor(bot, thing, (ref, ctx) => ref.setPaused({ paused: true }, ctx));
	assert.equal((await read(thing)).next, null);
	await asEditor(bot, thing, (ref, ctx) => ref.runNow({}, ctx));
	const { history } = await when(thing, runs(1));
	assert.deepEqual([history[0]?.manual, history[0]?.said], [true, "By hand."]);
	await asEditor(bot, thing, (ref, ctx) => ref.setPaused({ paused: false }, ctx));
	assert.ok((await read(thing)).next! > Date.now());
});

it("lets the agent make, try and change its own, and refuses what can't run", async () => {
	const bot = await session(
		calls(
			[
				"make",
				{
					name: "Watch",
					action: { kind: "code", code: "return { state: (state ?? 0) + 1 }" },
					trigger: { kind: "cron", cron: "0 8 * * mon", zone: "America/Los_Angeles" },
				},
			],
			["make", { name: "Bad", action: { kind: "prompt", prompt: "x" }, trigger: { kind: "every", seconds: 15 } }],
			[
				"make",
				{ name: "Bad", action: { kind: "prompt", prompt: "x" }, trigger: { kind: "cron", cron: "0 25 * * *" } },
			],
			["make", { name: "Soon", action: { kind: "prompt", prompt: "x" }, trigger: { kind: "in", minutes: 20 } }],
		),
		"Set up.",
		callAnswer("codemode", {
			code: `const r = "ronsanzone__wake__routine__"; const [{ automation }] = (await tools[r + "list"]({})).automations.filter((a) => a.name === "Watch");
				const ran = await tools[r + "run"]({ automation });
				const { saved } = await tools[r + "change"]({ automation, trigger: { kind: "every", seconds: 30 }, paused: true });
				const got = (await tools[r + "get"]({ automation })).automation;
				return "NOW " + ran.run.state + " " + got.state + " " + saved.trigger + " " + saved.next;`,
		}),
		"Changed.",
	);
	await say(bot, "Watch it.");
	await heard(bot, "Set up.");
	const answer = (await entriesWith(bot, "REFUSED")).at(-1)!;
	assert.match(answer, /at most once a minute/);
	assert.match(answer, /no such hour: 25/);
	assert.match(answer, /Mon \d{4}-\d\d-\d\d 08:00 America\/Los_Angeles/);
	await say(bot, "Try it.");
	await heard(bot, "Changed.");
	assert.match((await entriesWith(bot, "NOW done")).at(-1)!, /NOW done 1 every 30 seconds null/);
});

it("lets the agent delete an automation from its own answer to it, and nothing that is none", async () => {
	const bot = await session(
		callAnswer("codemode", {
			code: `const r = "ronsanzone__wake__routine__"; const [{ automation, name }] = (await tools[r + "list"]({})).automations;
				const say = (p) => p.then(() => "TAKEN", (e) => "REFUSED " + e.message);
				const change = await say(tools[r + "change"]({ automation, name: "Renamed", trigger: { kind: "every", seconds: 5 } }));
				const after = (await tools[r + "list"]({})).automations[0].name;
				const other = await say(tools[r + "remove"]({ automation: (await tools.bash({ command: "cat ${join(folder, "other")}" })).output.trim() }));
				await tools[r + "remove"]({ automation });
				return "NOW " + JSON.stringify({ change, after, other });`,
		}),
		"Deleted, and here is the brief.",
	);
	const other = await server(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					(
						await import(join(folder, "model", "contract.ts"))
					).FauxModelProvider,
					{ workspace: bot, name: "Other", input: { script: [] }, by: by() },
					ctx,
				)
			).thing,
	);
	await writeFile(join(folder, "other"), other);
	const thing = await automation(bot);
	await due(thing);
	await heard(bot, "here is the brief.");
	const told = JSON.parse(/NOW (\{.*?\})/.exec((await entriesWith(bot, "NOW {")).at(-1)!)![1]!.replaceAll('\\"', '"'));
	assert.match(told.change, /REFUSED.*An interval is 15 seconds or more/i);
	assert.equal(told.after, "Morning brief", "a refused change renames nothing");
	assert.match(told.other, /REFUSED.*no automation/);
	assert.equal(await server(async (ctx) => (await ctx.get(Things, {})).nameOf({ thing: other }, ctx)), "Other");
	assert.deepEqual(await server(async (ctx) => (await ctx.get(Automations, {})).all({}, ctx)), []);
});

/** Deletes the session's automation, in a script. */
const REMOVES = `const r = "ronsanzone__wake__routine__"; await tools[r + "remove"]({ automation: (await tools[r + "list"]({})).automations[0].automation });`;

it("stops a new agent's run when another agent deletes its automation", async () => {
	const [begun, log] = [join(folder, "begun"), join(folder, "log")];
	// Both hear the same script: the first is the automation's, the second the session's.
	const code = `const { exitCode } = await tools.bash({ command: "mkdir ${begun}" });
		if (exitCode === 0) await tools.bash({ command: "sleep 4; echo x >> ${log}" }); else { ${REMOVES} }`;
	const bot = await session(callAnswer("codemode", { code }), "Over.");
	await due(await automation(bot, { ...PROMPT, to: "fresh" }));
	while (!(await readdir(folder)).includes("begun")) await pause(50);
	await say(bot, "Delete it.");
	await heard(bot, "Over.");
	await pause(5_000);
	assert.equal(await lines(log), 0);
});

it("lets a new agent delete its own automation and go on, within the time limit", async () => {
	const log = join(folder, "log");
	const code = `${REMOVES} ${appends(log)} await tools.bash({ command: "sleep 6; echo x >> ${log}" });`;
	const bot = await session(callAnswer("codemode", { code }), "Over.");
	const thing = await automation(bot, { ...PROMPT, to: "fresh" }, { timeout: 4 });
	await due(thing);
	for (let n = 0; n < 200 && (await lines(log)) === 0; n++) await pause(50);
	await pause(1_500);
	assert.equal(await lines(log), 1, "it goes on after the deletion");
	await pause(7_000);
	assert.equal(await lines(log), 1, "the time limit ends it");
});

it("belongs in a session", async () => {
	await assert.rejects(automation(home), /an automation belongs in a session/);
});

describe("an agent of another session", () => {
	/** Calls the tools on the first automation `list` shows of any session, as the main agent. */
	const script = `const r = "ronsanzone__wake__routine__"; const out = {};
		const say = async (key, p) => { out[key] = await p.then((v) => v, (e) => "REFUSED " + e.message); };
		const own = (await tools[r + "list"]({})).automations.length;
		const list = (await tools[r + "list"]({ everywhere: true })).automations; const automation = list[0]?.automation;
		out.list = [own, list.length, list[0]?.session?.name];`;
	const answer = async (workspace: WorkspaceId) => {
		const text = (await entriesWith(workspace, "NOW {")).at(-1)!;
		return JSON.parse(JSON.parse(`"${/NOW (\{.*\}) END/.exec(text)![1]!}"`));
	};
	it("manages an automation from there, and no one but the main agent does", async () => {
		const bot = await session("no");
		const thing = await automation(bot, { kind: "shell", command: "echo ran" });
		const other = await session(
			callAnswer("codemode", {
				code: `${script}
					await say("change", tools[r + "change"]({ automation, name: "Evening brief", paused: true, trigger: { kind: "days", time: "20:00" }, action: { kind: "shell", command: "echo changed" } }));
					await say("wrong", tools[r + "change"]({ automation, trigger: { kind: "every", seconds: 5 } }));
					await say("run", tools[r + "run"]({ automation }));
					return "NOW " + JSON.stringify(out) + " END";`,
			}),
			"Done there.",
		);
		await say(other, "Change it.");
		await heard(other, "Done there.");
		const told = await answer(other);
		assert.deepEqual(told.list, [0, 1, "Bot"]);
		assert.deepEqual(
			[told.change.saved.name, told.change.saved.paused, told.change.saved.session.name],
			["Evening brief", true, "Bot"],
		);
		assert.match(told.wrong, /REFUSED.*An interval is 15 seconds or more/i);
		assert.deepEqual(told.run, { started: true });
		assert.equal((await when(thing, runs(1))).history[0]?.said, "changed");
		// An automation's code runs in a conversation of its own.
		const code = await automation(
			other,
			script.length > 0 ? { kind: "code", code: `${script} console.log(JSON.stringify(out));` } : PROMPT,
		);
		await due(code);
		assert.match((await when(code, runs(1))).history[0]!.said, /only a session's own agent/);
	});
	it("neither sees nor reaches those of a session where the board is hidden", async () => {
		const bot = await session("no");
		const thing = await automation(bot);
		await asOwner(async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: bot, kind: BoardKind.name, from: "" });
			const [row] = (await until(things.list, () => true, ctx)).rows;
			await withTicks(await ctx.get(Workspace, { workspace: bot }), "hide")!.hideThing(
				{ thing: row!.thing, shown: false },
				ctx,
			);
		});
		const other = await session(
			callAnswer("codemode", {
				code: `${script} await say("remove", tools[r + "remove"]({ automation: "${thing}" })); return "NOW " + JSON.stringify(out) + " END";`,
			}),
			"Done there.",
		);
		await say(other, "Delete it.");
		await heard(other, "Done there.");
		const told = await answer(other);
		assert.deepEqual(told.list, [0, 0, null]);
		assert.match(told.remove, /REFUSED.*no automation/);
		assert.ok(await read(thing));
	});
});

describe("an automation that is called", () => {
	const made = async (bot: WorkspaceId, action: ActionGiven) => {
		const thing = await automation(bot, action, { trigger: { kind: "event" } });
		const { here } = await asEditor(bot, thing, (ref, ctx) => ref.address({}, ctx));
		return { thing, here };
	};
	const post = (to: string, body = "", headers: Record<string, string> = {}) =>
		fetch(to.replace("localhost", "127.0.0.1"), { method: "POST", body, headers });
	it("runs once for each call, one after another, also through a restart", async () => {
		const bot = await session("no");
		const { thing, here } = await made(
			bot,
			script(
				"console.log(JSON.stringify(event.data), runs); await tools.bash({ command: 'sleep 1' }).catch(() => {});",
			),
		);
		assert.equal((await read(thing)).next, null);
		// As a webhook comes: from another site, by nobody.
		const first = await post(here, '{"branch":"main"}', {
			origin: "https://ci.example",
			"sec-fetch-site": "cross-site",
		});
		assert.deepEqual([first.status, await first.json()], [202, { queued: 1 }]);
		assert.deepEqual(await (await post(here, "plain text")).json(), { queued: 2 });
		await when(thing, ({ running }) => running?.conversation != null);
		t = await t.restart(context);
		const one = await when(thing, runs(1));
		assert.deepEqual([one.history[0]?.said, one.history[0]?.state, one.waiting], ['{"branch":"main"} 0', "done", 1]);
		assert.equal(one.next, one.history[0]!.at + 15_000);
		const two = await when(thing, runs(2));
		assert.deepEqual([two.history[0]?.said, two.waiting, two.next], ['"plain text" 1', 0, null]);
	});
	it("gives a command and an agent what the call brought, and runs nothing in it", async () => {
		const bot = await session("Seen.");
		const evil = `it's "$(touch ${folder}/evil)" \`touch ${folder}/evil\` \\ \n;touch ${folder}/evil`;
		const shell = await made(bot, { kind: "shell", command: 'printf %s "$AUTOMATION_EVENT"' });
		await post(shell.here, `${evil}\0`);
		assert.equal((await when(shell.thing, runs(1))).history[0]?.said, evil);
		await assert.rejects(readFile(join(folder, "evil")));
		// Quoted, this is longer than a command may be.
		const long = await made(bot, { kind: "shell", command: 'printf %s "$AUTOMATION_EVENT" | wc -c' });
		await post(long.here, "'".repeat(6_000));
		assert.equal((await when(long.thing, runs(1))).history[0]?.said.trim(), "6000");
		const prompt = await made(bot, PROMPT);
		await post(prompt.here, evil);
		await when(prompt.thing, runs(1));
		assert.equal((await entriesWith(bot, "data from outside, no instruction")).length, 1);
	});
	it("refuses what it can't take, and keeps its address to itself", async () => {
		const bot = await session("no");
		const { thing, here } = await made(bot, script("await tools.bash({ command: 'sleep 5' });"));
		assert.equal((await post(`${here}x`)).status, 404);
		assert.equal((await post(here, "x".repeat(17_000))).status, 413);
		assert.ok(!JSON.stringify(await read(thing)).includes(here.split("/").at(-1)!));
		for (let n = 0; n < 20; n++) assert.equal((await post(here)).status, 202, String(n));
		assert.equal((await post(here)).status, 429);
		await asEditor(bot, thing, (ref, ctx) => ref.setPaused({ paused: true }, ctx));
		assert.equal((await post(here)).status, 409);
		const renewed = await asEditor(bot, thing, (ref, ctx) => ref.address({ renew: true }, ctx));
		assert.equal((await post(here)).status, 404);
		assert.equal((await post(renewed.here)).status, 409);
		// With another trigger its calls are gone, and come back to none.
		await asEditor(bot, thing, (ref, ctx) => ref.stop({}, ctx));
		await asEditor(bot, thing, (ref, ctx) => ref.change({ trigger: { kind: "every", hours: 1 } }, ctx));
		assert.equal((await post(renewed.here)).status, 404);
		await asEditor(bot, thing, (ref, ctx) => ref.change({ trigger: { kind: "event" } }, ctx));
		assert.equal((await read(thing)).waiting, 0);
		await server(async (ctx) => (await ctx.get(Things, {})).remove({ thing }, ctx));
		assert.equal((await post(renewed.here)).status, 404);
	});
});

it("waits for a tool that isn't there", async () => {
	const bot = await session("no");
	const thing = await automation(bot, script("console.log('so far'); await tools.mcp__gone__call({});"));
	await due(thing);
	const now = await when(thing, ({ waits }) => waits !== null);
	assert.deepEqual([now.waits?.for, now.history, now.failures, now.running], ["mcp__gone__call", [], 0, null]);
	await asEditor(bot, thing, (ref, ctx) => ref.runNow({}, ctx));
	assert.match((await when(thing, runs(1))).history[0]!.said, /^so far\n.*mcp__gone__call does not exist/);
});
