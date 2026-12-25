// The devices on a real server.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cp, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
	owner as machineOwner,
	type PagePerson,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { MyDevices } from "../contract.ts";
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
		if (/\.(tsx?|json)$/.test(name)) await cp(join(ROOT, name), join(folder, "plugin", name));
	}
	t = await testServer({ plugins: [join(folder, "plugin")] }, context);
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
