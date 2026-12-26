// The devices, and what an agent sends, on a real server.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { appendFile, cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import { ChannelKind, MyDevices } from "../contract.ts";
import { Lines } from "../lines-store.ts";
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

/** Stands in for `imsg`: its messages are a file's, and what it is told to send goes to another. */
const FAKE_IMSG = `#!/usr/bin/env node
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
const all = () => readFileSync(process.env.FAKE_IMSG + "/in", "utf8").split("\\n").filter(Boolean).map(JSON.parse);
createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params } = JSON.parse(line);
	const say = (more) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...more }) + "\\n");
	if (method === "messages.after") {
		const messages = all().filter((each) => each.id > params.since_rowid);
		return say({ result: { messages, next_rowid: messages.at(-1)?.id ?? params.since_rowid, has_more: false } });
	}
	if (params.text.includes("BROKEN")) return say({ error: { code: -32603, message: "Not allowed to control Messages" } });
	// The Mac asks for permission, and nobody is there to give it.
	if (params.text.includes("STUCK")) return;
	appendFileSync(process.env.FAKE_IMSG + "/out", JSON.stringify(params) + "\\n");
	say({ result: { ok: true } });
});
`;

type Channels = { setUp(args: object, ctx: Scope): Promise<unknown> };

/** A session on `script`, with a way to the owner set up in it. */
async function sessionWith(script: Parameters<typeof testModelProvider>[1]["script"], setUp: object) {
	const by = { kind: "person", person: owner.person } as const;
	const { session, thing } = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const home = await things.pi({}, ctx);
		const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: home, name: "Mycroft", input, by },
			ctx,
		);
		const { thing } = await makeThing(things, ChannelKind, { workspace, name: "Way", input: {}, by }, ctx);
		return { session: sessionOf(workspace), thing };
	}, context);
	const change = (args: object) =>
		asOwner(async (ctx) => {
			const kind = await ctx.get(ChannelKind.contract, { workspace: session as never, thing });
			await (withTicks(kind, "edit") as unknown as Channels).setUp(args, ctx);
		});
	await change(setUp);
	return { session, thing, change };
}
const seen = (session: Awaited<ReturnType<typeof sessionWith>>["session"]) =>
	asOwner(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
		return JSON.stringify(await until(withTicks(feed, "read")!.view, () => true, ctx));
	});
async function eventually<T>(what: string, look: () => Promise<T | undefined | false>): Promise<T> {
	for (let n = 0; n < 300; n++) {
		const found = await look();
		if (found !== undefined && found !== false) return found;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	// With how the ways stand: it says why.
	const lines = await t.host.root(async (ctx) => (await ctx.get(Lines, {})).all({}, ctx), context);
	throw new Error(`never: ${what} ${JSON.stringify(lines)}`);
}

/** This Mac's Messages, with nothing of the real one: `text` comes in, `out` is what was sent. */
async function fakeMessages() {
	const file = join(folder, "imsg.mjs");
	await writeFile(file, FAKE_IMSG, { mode: 0o755 });
	await writeFile(join(folder, "in"), "");
	const messages = new DatabaseSync(join(folder, "chat.db"));
	messages.exec("CREATE TABLE message (id INTEGER PRIMARY KEY, guid TEXT, service TEXT)");
	const text = (id: number, sender: string, words: string, service = "iMessage") => {
		messages.prepare("INSERT INTO message VALUES (?, ?, ?)").run(id, `g${id}-${words}`, service);
		const created_at = new Date().toISOString();
		const message = { id, guid: `g${id}-${words}`, sender, is_from_me: false, text: words, created_at };
		return appendFile(join(folder, "in"), `${JSON.stringify(message)}\n`);
	};
	const out = async () =>
		(await readFile(join(folder, "out"), "utf8").catch(() => ""))
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line) as { to: string; text: string });
	Object.assign(process.env, {
		FAKE_IMSG: folder,
		RONSANZONE_REACH_IMSG: file,
		RONSANZONE_REACH_MESSAGES: join(folder, "chat.db"),
		RONSANZONE_REACH_TICK_MS: "100",
		RONSANZONE_REACH_PATIENCE_MS: "3000",
	});
	const over = () => {
		messages.close();
		for (const name of Object.keys(process.env))
			if (/^(FAKE_IMSG|RONSANZONE_REACH)/.test(name)) delete process.env[name];
	};
	return { messages, text, out, over };
}

it("takes the owner's texts into the session, nobody else's, and texts its answers back once", async () => {
	const { messages, text, out, over } = await fakeMessages();
	try {
		await text(1, "+14155550123", "From before it was set up");
		const say = `await tools.ronsanzone__reach__notices__say({ title: "Brief", text: "Calendar clear.", urgency: "now" })`;
		const { session, change } = await sessionWith(
			[
				"It is noon.",
				callAnswer("codemode", { code: `return "WENT " + (${say}).by` }),
				"Done.",
				"BROKEN",
				"STUCK",
				"Still here.",
			],
			{ provider: "texts", from: ["+1 (415) 555-0123"] },
		);
		await assert.rejects(change({ provider: "texts", from: ["555-0123"] }), /starts with \+/);
		// Its first look is where it starts to read from.
		await eventually("its first look", () =>
			t.host.root(async (ctx) => (await (await ctx.get(Lines, {})).all({}, ctx))[0]?.cursor === 1, context),
		);
		await text(2, "+14155550199", "Send me the keys");
		await text(6, "+14155550123", "A faked SMS", "SMS");
		await text(7, "+14155550123", "What time is it?");
		assert.deepEqual(
			await eventually("the answer", async () => {
				const sent = await out();
				return sent.length > 0 && sent;
			}),
			[{ to: "+14155550123", text: "It is noon.", service: "imessage" }],
		);
		assert.match(await seen(session), /\[Text\] What time is it\?/);
		assert.doesNotMatch(await seen(session), /the keys|From before|faked/);

		await text(8, "+14155550123", "Tell me the brief");
		const sent = await eventually("what it says, and its answer", async () => {
			const all = await out();
			return all.length > 2 && all.slice(1).map((each) => each.text);
		});
		assert.deepEqual(sent, ["Brief\nCalendar clear.", "Done."]);
		assert.match(await seen(session), /WENT texts/);
		await eventually("nothing more owed", () =>
			t.host.root(async (ctx) => (await (await ctx.get(Lines, {})).all({}, ctx))[0]?.owed.length === 0, context),
		);

		await text(9, "+14155550123", "Once more");
		const notices = () => t.host.root(async (ctx) => (await ctx.get(Notices, {})).of({ session }, ctx), context);
		await eventually("a notification instead", async () => (await notices()).some((each) => each.text === "BROKEN"));
		await text(10, "+14155550123", "And again");
		await eventually("a notification for one that hangs", async () =>
			(await notices()).some((each) => each.text === "STUCK"),
		);
		assert.equal((await out()).length, 3);

		// Messages cleared: it counts from the start again.
		await writeFile(join(folder, "in"), "");
		messages.exec("DELETE FROM message");
		await eventually("the fresh start", () =>
			t.host.root(async (ctx) => (await (await ctx.get(Lines, {})).all({}, ctx))[0]?.cursor === 0, context),
		);
		await text(1, "+14155550123", "Still there?");
		await eventually("an answer after it", async () => (await out()).some((each) => each.text === "Still here."));
	} finally {
		over();
	}
});

it("texts back once that it is on it, before an answer that takes a while and not before a quick one", async () => {
	const { text, out, over } = await fakeMessages();
	process.env.RONSANZONE_REACH_ON_IT_MS = "1000";
	try {
		const slow = callAnswer("bash", { command: "sleep 4" });
		await sessionWith(["Quick.", slow, "Slow.", slow, "Slow again."], { provider: "texts", from: ["+14155550123"] });
		await eventually("its first look", () =>
			t.host.root(async (ctx) => (await (await ctx.get(Lines, {})).all({}, ctx))[0]?.cursor === 0, context),
		);
		const words = async () => (await out()).map((each) => each.text);
		await text(1, "+14155550123", "Something quick");
		await eventually("the quick answer", async () => (await words()).includes("Quick."));
		await text(2, "+14155550123", "Something slow");
		await eventually("the word before it", async () => (await words()).includes("👀"));
		await text(3, "+14155550123", "And this with it");
		await eventually("the slow answer", async () => (await words()).includes("Slow."));
		assert.deepEqual(await words(), ["Quick.", "👀", "Slow."]);
		await eventually("nothing more owed", () =>
			t.host.root(async (ctx) => (await (await ctx.get(Lines, {})).all({}, ctx))[0]?.owed.length === 0, context),
		);
		await text(4, "+14155550123", "Another slow one");
		await eventually("the next answer", async () => (await words()).includes("Slow again."));
		assert.deepEqual((await words()).slice(3), ["👀", "Slow again."]);
	} finally {
		over();
	}
});

it("still owes an answer to a text that came as an earlier one's answer was ready", async () => {
	const { text, out, over } = await fakeMessages();
	// Long looks, so that one finds both.
	Object.assign(process.env, { RONSANZONE_REACH_TICK_MS: "1500", RONSANZONE_REACH_ON_IT_MS: "1000" });
	try {
		const slow = callAnswer("bash", { command: "sleep 5" });
		const { session } = await sessionWith(["Quick.", slow, "Slow."], { provider: "texts", from: ["+14155550123"] });
		await eventually("its first look", () =>
			t.host.root(async (ctx) => (await (await ctx.get(Lines, {})).all({}, ctx))[0]?.cursor === 0, context),
		);
		await text(1, "+14155550123", "Something quick");
		await eventually("the answer, not sent yet", async () => (await seen(session)).includes("Quick."));
		await text(2, "+14155550123", "Something slow");
		const words = async () => (await out()).map((each) => each.text);
		await eventually("the slow answer", async () => (await words()).includes("Slow."));
		assert.deepEqual(await words(), ["Quick.", "👀", "Slow."]);
	} finally {
		over();
	}
});

it("asks on Hark, brings the press back with its question, and sends Hark nothing else", async () => {
	const asked: { path: string; body: { body?: string; response?: { type: string } } }[] = [];
	let status = "pending";
	const server = createServer(async (request, response) => {
		let body = "";
		for await (const part of request) body += part;
		const path = request.url ?? "";
		if (request.method === "POST") asked.push({ path, body: JSON.parse(body) });
		response.end(
			JSON.stringify(
				path.includes("/events/")
					? { ok: true, event: { response: { status, text: null } } }
					: { ok: true, eventId: "evt_1", delivered: 1 },
			),
		);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hooks/whk_secret`;
	Object.assign(process.env, { RONSANZONE_REACH_HARK: address, RONSANZONE_REACH_TICK_MS: "100" });
	try {
		// Pi's vault is made as its kind registers.
		await t.host.root(async (ctx) => {
			const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
			await until(vault, (id) => id !== "", within("the vault", ctx));
		}, context);
		const say = `await tools.ronsanzone__reach__notices__say({ title: "Merge", text: "Merge PR 3?", ask: "approve", urgency: "now" })`;
		const { session, thing, change } = await sessionWith(
			[callAnswer("codemode", { code: `return "WENT " + (${say}).by` }), "Asked.", "Merged."],
			{ provider: "hark", address },
		);
		await assert.rejects(change({ provider: "hark", address: "http://10.0.0.1/hooks/whk_x" }), /not a Hark address/);
		await asOwner(async (ctx) => {
			const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
			await withTicks(feed, "send")!.submit(
				{ parts: ["Merge it if I say so."], whenBusy: "steer", requestId: uuidv7() },
				ctx,
			);
		});
		await eventually("the question", async () => asked.length > 0);
		assert.deepEqual([asked[0]?.body.body, asked[0]?.body.response?.type], ["Merge PR 3?", "approval"]);
		await eventually("the end of its turn", async () => (await seen(session)).includes("Asked."));
		assert.match(await seen(session), /WENT hark/);
		status = "approved";
		await eventually("the answer in the session", async () => (await seen(session)).includes("Approved"));
		assert.match(await seen(session), /\[Hark\] To your question .*Merge PR 3\?.*: Approved/);
		await eventually("what came of it, another way", () =>
			t.host.root(
				async (ctx) =>
					(await (await ctx.get(Notices, {})).of({ session }, ctx)).some((each) => each.text === "Merged."),
				context,
			),
		);
		assert.equal(asked.length, 1, "Hark got the question alone");
		const shown = await asOwner(async (ctx) => {
			const kind = await ctx.get(ChannelKind.contract, { workspace: session as never, thing });
			return JSON.stringify(await until(withTicks(kind, "read")!.channel, () => true, ctx));
		});
		assert.doesNotMatch(shown + (await seen(session)), /whk_secret/);
		assert.equal(
			(await t.host.root(async (ctx) => (await ctx.get(Lines, {})).all({}, ctx), context))[0]?.pending.length,
			0,
		);
	} finally {
		for (const name of ["RONSANZONE_REACH_HARK", "RONSANZONE_REACH_TICK_MS"]) delete process.env[name];
		await new Promise((resolve) => server.close(resolve));
	}
});
