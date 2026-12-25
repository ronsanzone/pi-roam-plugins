// The devices, and what an agent sends, on a real server.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cp, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
import { MyDevices } from "../contract.ts";
import { Notices } from "../notices-store.ts";
import { generateVapidKeys } from "../push.ts";
import { Devices } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Scope = Parameters<Parameters<TestServer["host"]["root"]>[0]>[0];

let t: TestServer;
let folder: string;
let owner: PagePerson;
beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "reach-")));
	for (const name of await readdir(ROOT)) {
		if (/\.(tsx?|json|css)$/.test(name)) await cp(join(ROOT, name), join(folder, "plugin", name));
	}
	t = await testServer({ plugins: [join(folder, "plugin"), TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
});
afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});
const asOwner = async <T>(fn: (ctx: Scope) => Promise<T>): Promise<T> =>
	(await t.client(owner, context)).root(fn as never, context) as Promise<T>;
const subscription = (endpoint = "https://web.push.apple.com/one") => ({
	endpoint,
	keys: { p256dh: generateVapidKeys().publicKey, auth: randomBytes(16).toString("base64url") },
});

it("keeps a person's devices and its signing key over a restart, one row a browser", async () => {
	const { id, key } = await asOwner(async (ctx) => {
		const mine = await ctx.get(MyDevices, {});
		const key = await until(mine.publicKey, (value) => value !== "", ctx);
		const { id } = await mine.add({ subscription: subscription(), label: "iPhone" }, ctx);
		assert.equal((await mine.add({ subscription: subscription(), label: "iPhone" }, ctx)).id, id, "the same browser");
		return { id, key };
	});
	t = await t.restart(context);
	await asOwner(async (ctx) => {
		const mine = await ctx.get(MyDevices, {});
		assert.equal(await until(mine.publicKey, (value) => value !== "", ctx), key);
		const [device] = await until(mine.devices, (list) => list.length === 1, ctx);
		assert.deepEqual([device?.id, device?.label, device?.last], [id, "iPhone", null]);
		await mine.remove({ id }, ctx);
		await until(mine.devices, (list) => list.length === 0, ctx);
		await assert.rejects(mine.test({ id, seconds: 0 }, ctx), /not on/);
		await assert.rejects(
			mine.add({ subscription: subscription("https://10.0.0.1/x"), label: "x" }, ctx),
			/push service/,
		);
	});
});

it("drops a device its push service says is gone, and keeps one it couldn't reach", async () => {
	const id = await asOwner(async (ctx) => {
		return (await (await ctx.get(MyDevices, {})).add({ subscription: subscription(), label: "iPhone" }, ctx)).id;
	});
	const tried = (status: number) =>
		t.host.root(async (ctx) => {
			const store = await ctx.get(Devices, {});
			await store.tried({ id, at: 1, status }, ctx);
			return (await store.all({ person: owner.person }, ctx)).map(({ device }) => device.last?.status);
		}, context);
	assert.deepEqual(await tried(0), [0]);
	assert.deepEqual(await tried(410), []);
});

it("lets an agent say something once, and tells it when the owner has no device or sleeps", async () => {
	const say = `await tools.ronsanzone__reach__notices__say({ title: "Brief", text: "Calendar clear." })`;
	const script = [
		callAnswer("codemode", { code: `return "FIRST " + (${say}).state` }),
		"Told.",
		callAnswer("codemode", { code: `const said = ${say}; return "SECOND " + said.state + " " + said.until` }),
		"Told again.",
	];
	const session = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const home = await things.pi({}, ctx);
		const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
		const by = { kind: "person", person: owner.person } as const;
		return sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace: home, name: "Brief", input, by }, ctx)).workspace,
		);
	}, context);
	const ask = (text: string, answer: string) =>
		asOwner(async (ctx) => {
			const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
			await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
			await until(
				withTicks(feed, "read")!.view,
				(view) => JSON.stringify(view).includes(answer),
				within(answer, ctx),
			);
		});
	const notices = <T>(fn: (store: Awaited<ReturnType<typeof open>>, ctx: Scope) => Promise<T>) =>
		t.host.root(async (ctx) => fn(await open(ctx), ctx), context);
	const open = (ctx: Scope) => ctx.get(Notices, {});
	// Quiet at no hour, then at every one: from now on for all but a minute of the day.
	await notices((store, ctx) => store.setQuiet({ on: false, from: "00:00", to: "00:00", zone: "UTC" }, ctx));
	await ask("Tell me.", "Told.");
	const [first] = await notices((store, ctx) => store.of({ session }, ctx));
	assert.deepEqual([first?.state, first?.title, first?.text], ["nowhere", "Brief", "Calendar clear."]);

	const hour = new Date().getUTCHours();
	const at = (h: number) => `${String((h + 24) % 24).padStart(2, "0")}:00`;
	await notices((store, ctx) => store.setQuiet({ on: true, from: at(hour - 1), to: at(hour + 2), zone: "UTC" }, ctx));
	await ask("Tell me again.", "Told again.");
	const all = await notices((store, ctx) => store.of({ session }, ctx));
	assert.equal(all.length, 2);
	assert.equal(all.find(({ id }) => id !== first?.id)?.state, "waiting");
});
