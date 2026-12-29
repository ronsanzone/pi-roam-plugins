// The outlet end to end on a real Pi: pairing and its card's owner rule, hello and its session, complete with text and
// a forced tool, ask with the app's tool called in the middle, stop, a dropped and a new socket, and a revoked sign-in.
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	type SignInId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things, WebSocket as WsClient } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import {
	callAnswer,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { Pairing } from "../contract.ts";
import { isLoopbackAddress, localPairRequest } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
type Scope = Parameters<Parameters<TestServer["host"]["root"]>[0]>[0];

type Frame = Record<string, unknown> & { readonly t: string };

type WsLike = {
	on(event: string, listener: (...args: never[]) => void): void;
	send(data: string): void;
	close(): void;
	readonly readyState: number;
};

const Ws = WsClient as unknown as new (url: string, options: { headers: Record<string, string> }) => WsLike;

let t: TestServer;
let folder: string;
let owner: PagePerson;
let ownerClient: Awaited<ReturnType<TestServer["client"]>>;
let pi: string;

async function install(): Promise<void> {
	for (const name of await readdir(ROOT)) {
		if (/\.(tsx?|json|css)$/.test(name)) await cp(join(ROOT, name), join(folder, "plugin", name));
	}
}

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "outlet-")));
	await install();
	t = await testServer({ plugins: [join(folder, "plugin"), TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	ownerClient = await t.client(owner, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
});

afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

async function asServer<T>(fn: (ctx: Scope) => Promise<T>): Promise<T> {
	return t.host.root(fn, context) as Promise<T>;
}

async function asOwner<T>(fn: (ctx: Scope) => Promise<T>): Promise<T> {
	return ownerClient.root(fn as never, context) as Promise<T>;
}

async function modelProvider(script: readonly string[], name: string): Promise<string> {
	return testModelProvider(t, { workspace: pi as never, by: owner, script, name }, context);
}

async function pair(app: string): Promise<{ pair: string; code: string }> {
	const answer = await fetch(`http://127.0.0.1:${t.port}/x/ronsanzone.outlet/pair`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ app }),
	});
	assert.equal(answer.status, 200);
	return (await answer.json()) as { pair: string; code: string };
}

async function poll(pairId: string): Promise<Record<string, unknown>> {
	const answer = await fetch(`http://127.0.0.1:${t.port}/x/ronsanzone.outlet/pair/${pairId}`);
	assert.equal(answer.status, 200);
	return (await answer.json()) as Record<string, unknown>;
}

async function allow(pairId: string): Promise<void> {
	await asOwner(async (ctx) => {
		const pairing = await ctx.get(Pairing, {});
		try {
			await pairing.allow({ pair: pairId }, ctx);
		} finally {
			pairing.release();
		}
	});
}

async function tokenFor(app: string): Promise<string> {
	const made = await pair(app);
	await allow(made.pair);
	const got = await poll(made.pair);
	assert.equal(got.state, "allowed");
	assert.equal(typeof got.token, "string");
	return got.token as string;
}

class AppSocket {
	readonly ws: WsLike;
	readonly frames: Frame[] = [];
	readonly #waiting: { predicate: (frame: Frame) => boolean; resolve: (frame: Frame) => void }[] = [];
	readonly #consumed = new Set<number>();
	#closed: { code: number; reason: string } | undefined;
	readonly #closeWaiting: ((info: { code: number; reason: string }) => void)[] = [];
	readonly #opened: Promise<void>;

	constructor(token: string) {
		this.ws = new Ws(`ws://127.0.0.1:${t.port}/x/ronsanzone.outlet/socket`, {
			headers: { authorization: `Bearer ${token}` },
		});
		this.ws.on("message", (data: Buffer | string) => {
			const frame = JSON.parse(String(data)) as Frame;
			this.frames.push(frame);
			this.#flush();
		});
		this.ws.on("close", (code: number, reason: Buffer | string) => {
			this.#closed = { code, reason: String(reason) };
			for (const wake of this.#closeWaiting) wake(this.#closed);
		});
		this.ws.on("error", () => {});
		this.#opened = new Promise((resolve, reject) => {
			this.ws.on("open", resolve);
			this.ws.on("error", reject);
		});
	}

	async open(): Promise<void> {
		await this.#opened;
	}

	send(frame: Record<string, unknown>): void {
		this.ws.send(JSON.stringify(frame));
	}

	/** The next frame `predicate` wants, from the unconsumed ones; waits for it. */
	next(predicate: (frame: Frame) => boolean = () => true, timeoutMs = 20_000): Promise<Frame> {
		const found = this.#find(predicate);
		if (found !== undefined) return Promise.resolve(found);
		return new Promise((resolve, reject) => {
			const waiter = {
				predicate,
				resolve: (frame: Frame) => {
					clearTimeout(timer);
					resolve(frame);
				},
			};
			const timer = setTimeout(() => {
				const at = this.#waiting.indexOf(waiter);
				if (at >= 0) this.#waiting.splice(at, 1);
				reject(new Error(`never got the frame; saw ${JSON.stringify(this.frames.slice(-8))}`));
			}, timeoutMs);
			this.#waiting.push(waiter);
		});
	}

	#find(predicate: (frame: Frame) => boolean): Frame | undefined {
		for (let at = 0; at < this.frames.length; at++) {
			if (this.#consumed.has(at)) continue;
			const frame = this.frames[at]!;
			if (!predicate(frame)) continue;
			this.#consumed.add(at);
			return frame;
		}
		return undefined;
	}

	#flush(): void {
		for (const waiter of [...this.#waiting]) {
			const frame = this.#find(waiter.predicate);
			if (frame === undefined) continue;
			this.#waiting.splice(this.#waiting.indexOf(waiter), 1);
			waiter.resolve(frame);
		}
	}

	close(): void {
		this.ws.close();
	}

	closed(timeoutMs = 5_000): Promise<{ code: number; reason: string }> {
		if (this.#closed !== undefined) return Promise.resolve(this.#closed);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("socket never closed")), timeoutMs);
			this.#closeWaiting.push((info) => {
				clearTimeout(timer);
				resolve(info);
			});
		});
	}
}

const GLOW = {
	name: "glow",
	description: "Lights part of the map up.",
	parameters: {
		type: "object",
		properties: { color: { type: "string" } },
		required: ["color"],
	},
};

async function hello(socket: AppSocket, app: string, tools: readonly object[] = [GLOW]): Promise<Frame> {
	await socket.open();
	socket.send({
		t: "hello",
		app,
		version: "1.0.0",
		folder,
		tools,
	});
	const ready = await socket.next((frame) => frame.t === "ready" || frame.t === "failed");
	assert.equal(ready.t, "ready", JSON.stringify(ready));
	return ready;
}

it("only loopback pairs, one waiting pair per app, and only an owner allows", async () => {
	assert.equal(isLoopbackAddress("127.0.0.1"), true);
	assert.equal(isLoopbackAddress("::1"), true);
	assert.equal(isLoopbackAddress("10.0.0.2"), false);
	assert.equal(localPairRequest({ provenance: { kind: "local" }, remoteAddress: "127.0.0.1" }), true);
	assert.equal(localPairRequest({ provenance: { kind: "remote", host: "x" }, remoteAddress: "127.0.0.1" }), false);

	const first = await pair("Sketch");
	assert.match(first.code, /^\d{4}$/);
	const second = await pair("Sketch");
	assert.equal((await poll(first.pair)).state, "gone");
	assert.equal((await poll(second.pair)).state, "waiting");

	const ann = await person(t, { name: "Ann" }, context);
	const annClient = await t.client(ann, context);
	await assert.rejects(
		annClient.root(async (ctx) => {
			const pairing = await ctx.get(Pairing, {});
			try {
				await pairing.allow({ pair: second.pair }, ctx);
			} finally {
				pairing.release();
			}
		}, context),
		/owner|forbidden/i,
	);
	assert.equal((await poll(second.pair)).state, "waiting");

	await allow(second.pair);
	const allowed = await poll(second.pair);
	assert.equal(allowed.state, "allowed");
	assert.equal(typeof allowed.token, "string");
	assert.equal((await poll(second.pair)).state, "gone");

	const signInOf = (token: string) => token.slice(0, token.indexOf("."));
	await asServer(async (ctx) => {
		const signIns = await ctx.get(SignIns, {});
		try {
			const rows = await signIns.rows.ofIdentity.page({ provider: "outlet", subject: "Sketch" }, 10, ctx);
			assert.equal(rows.items.length, 1);
			const [row] = rows.items;
			assert.equal(row?.provider, "outlet");
			assert.equal(row?.subject, "Sketch");
			assert.equal(row?.label, "Sketch on this Mac");
			assert.equal(row?.kind, "device");
			assert.equal(row?.principal.kind, "person");
			assert.equal(row?.principal.kind === "person" ? row.principal.person : "", owner.person);
			assert.equal(row?.signIn, signInOf(allowed.token as string));
		} finally {
			signIns.release();
		}
	});

	const again = await pair("Sketch");
	await allow(again.pair);
	const renewed = await poll(again.pair);
	assert.equal(renewed.state, "allowed");
	assert.notEqual(signInOf(renewed.token as string), signInOf(allowed.token as string));
	await asServer(async (ctx) => {
		const signIns = await ctx.get(SignIns, {});
		try {
			const rows = await signIns.rows.ofIdentity.page({ provider: "outlet", subject: "Sketch" }, 10, ctx);
			assert.deepEqual(
				rows.items.map((row) => row.signIn),
				[signInOf(renewed.token as string)],
			);
		} finally {
			signIns.release();
		}
	});

	const declined = await pair("Sketch Two");
	await asOwner(async (ctx) => {
		const pairing = await ctx.get(Pairing, {});
		try {
			await pairing.refuse({ pair: declined.pair }, ctx);
		} finally {
			pairing.release();
		}
	});
	assert.equal((await poll(declined.pair)).state, "refused");
	assert.equal((await poll(declined.pair)).state, "gone");
});

it("hello makes one session; model switches it; complete streams text, and a text answer to a tool fails", async () => {
	const text = await modelProvider(["Hello from the outlet."], "Text");
	const other = await modelProvider(["Another model."], "Other");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	const ready = await hello(socket, "Sketch");
	const session = ready.session as string;
	assert.equal(typeof session, "string");
	assert.ok(Array.isArray(ready.models));
	assert.ok(
		(ready.models as readonly { provider: string; model: string; name: string }[]).some(
			(each) => each.provider === text && each.model === "faux-1",
		),
	);
	assert.ok(ready.model !== null && typeof ready.model === "object");
	const initial = (ready.model as { provider: string }).provider;
	assert.ok(initial === text || initial === other);
	const chosen = initial === text ? other : text;
	const expected = chosen === text ? "Hello from the outlet." : "Another model.";

	socket.send({ t: "model", provider: chosen, model: "faux-1", thinking: "off" });
	socket.send({
		t: "complete",
		id: "c1",
		system: "Be brief.",
		content: "Say hello.",
		model: { provider: chosen, model: "faux-1" },
		thinking: "off",
	});
	let streamed = "";
	for (;;) {
		const frame = await socket.next((each) => each.id === "c1");
		if (frame.t === "delta") {
			assert.equal(frame.kind, "text");
			streamed += String(frame.text);
			continue;
		}
		assert.equal(frame.t, "done", JSON.stringify(frame));
		assert.equal(frame.text, expected);
		assert.equal(streamed, expected);
		assert.equal(typeof frame.cost, "number");
		break;
	}

	socket.send({
		t: "complete",
		id: "c3",
		system: "Draw.",
		content: "Draw a circle.",
		model: { provider: chosen, model: "faux-1" },
		tool: {
			name: "draw",
			description: "Draws a shape.",
			parameters: { type: "object", properties: { shape: { type: "string" } }, required: ["shape"] },
		},
	});
	const failed = await socket.next((each) => each.id === "c3" && (each.t === "failed" || each.t === "done"));
	assert.equal(failed.t, "failed");
	assert.match(String(failed.why), /draw/);

	const row = await asServer(async (ctx) => {
		const workspace = await ctx.get(Workspace, { workspace: session as never });
		try {
			return { name: workspace.info.value.name, kind: workspace.info.value.kind };
		} finally {
			workspace.release();
		}
	});
	assert.match(row.name, /Sketch/);
	assert.equal(row.kind, SessionWorkspace.name);
	socket.close();
});

it("complete with a tool streams its arguments and answers with the call", async () => {
	const drawing = await modelProvider([callAnswer("draw", { shape: "circle" })], "Drawing");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	await hello(socket, "Sketch");
	socket.send({
		t: "complete",
		id: "c2",
		system: "Draw.",
		content: "Draw a circle.",
		model: { provider: drawing, model: "faux-1" },
		tool: {
			name: "draw",
			description: "Draws a shape.",
			parameters: { type: "object", properties: { shape: { type: "string" } }, required: ["shape"] },
		},
	});
	let args = "";
	for (;;) {
		const frame = await socket.next((each) => each.id === "c2");
		if (frame.t === "delta") {
			assert.equal(frame.kind, "args");
			args += String(frame.text);
			continue;
		}
		assert.equal(frame.t, "done", JSON.stringify(frame));
		assert.deepEqual(frame.args, { shape: "circle" });
		assert.deepEqual(JSON.parse(args), { shape: "circle" });
		break;
	}
	socket.close();
});

it("ask sends the person's message, streams the agent's text and a step, and answers the app's tool call", async () => {
	const asking = await modelProvider([callAnswer("glow", { color: "amber" }), "It glows amber."], "Asking");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	const ready = await hello(socket, "Sketch");
	const session = ready.session as string;
	socket.send({ t: "model", provider: asking, model: "faux-1", thinking: "off" });
	socket.send({ t: "ask", id: "a1", text: "Light it up." });

	let steps = 0;
	let text = "";
	let called = false;
	for (;;) {
		const frame = await socket.next((each) => each.id === "a1" || (each.t === "call" && !called));
		if (frame.t === "call") {
			called = true;
			assert.equal(frame.name, "glow");
			assert.deepEqual(frame.args, { color: "amber" });
			socket.send({ t: "result", call: frame.call, ok: true });
			continue;
		}
		if (frame.t === "delta") {
			assert.equal(frame.kind, "text");
			text += String(frame.text);
			continue;
		}
		if (frame.t === "step") {
			steps++;
			assert.equal(frame.tool, "glow");
			assert.equal(frame.detail, "amber");
			continue;
		}
		assert.equal(frame.t, "done", JSON.stringify(frame));
		assert.equal(frame.text, "It glows amber.");
		assert.equal(text, "It glows amber.");
		break;
	}
	assert.equal(called, true, JSON.stringify(socket.frames));
	assert.equal(steps, 1);

	await asServer(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: session as SessionId, conversation: ROOT_MAIN });
		try {
			const read = withTicks(feed, "read")!;
			const page = await read.entries({ limit: 20, order: "descending" }, ctx);
			const input = page.items.find(
				(entry: unknown) =>
					JSON.stringify(entry).includes("pi.harness.input") &&
					JSON.stringify(entry).includes("Light it up.") &&
					JSON.stringify(entry).includes(owner.name),
			);
			assert.ok(input, "the person's message is in the transcript");
		} finally {
			feed.release();
		}
	});
	socket.close();
});

it("stop ends a complete and an ask", async () => {
	const long = "z".repeat(9_000);
	const streaming = await modelProvider([long], "Streaming");
	const calling = await modelProvider([callAnswer("glow", { color: "amber" })], "Calling");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	await hello(socket, "Sketch");

	socket.send({ t: "model", provider: streaming, model: "faux-1", thinking: "off" });
	socket.send({
		t: "complete",
		id: "s1",
		system: "",
		content: "Talk.",
		model: { provider: streaming, model: "faux-1" },
	});
	await socket.next((frame) => frame.t === "delta" && frame.id === "s1");
	socket.send({ t: "stop", id: "s1" });
	const stopped = await socket.next((frame) => frame.id === "s1" && frame.t === "failed");
	assert.equal(stopped.why, "stopped");
	await new Promise((resolve) => setTimeout(resolve, 150));
	assert.equal(
		socket.frames.some((frame) => frame.id === "s1" && frame.t === "done"),
		false,
	);

	socket.send({ t: "model", provider: calling, model: "faux-1", thinking: "off" });
	socket.send({ t: "ask", id: "s2", text: "Light it up." });
	const call = await socket.next((frame) => frame.t === "call");
	assert.equal(call.name, "glow");
	socket.send({ t: "stop", id: "s2" });
	const stoppedAsk = await socket.next((frame) => frame.id === "s2" && frame.t === "failed");
	assert.equal(stoppedAsk.why, "stopped");
	await new Promise((resolve) => setTimeout(resolve, 150));
	assert.equal(
		socket.frames.some((frame) => frame.id === "s2" && frame.t === "done"),
		false,
	);
	socket.close();
});

it("a dropped socket reconnects to the same session, and a revoked sign-in closes the socket", async () => {
	const text = await modelProvider(["Still here."], "Still");
	const token = await tokenFor("Sketch");
	const first = new AppSocket(token);
	const firstReady = await hello(first, "Sketch");
	const alongside = new AppSocket(token);
	const alongsideReady = await hello(alongside, "Sketch");
	assert.equal(alongsideReady.session, firstReady.session);
	alongside.close();
	await alongside.closed();
	first.close();
	await first.closed();

	const second = new AppSocket(token);
	const secondReady = await hello(second, "Sketch");
	assert.equal(secondReady.session, firstReady.session);
	second.send({
		t: "complete",
		id: "r1",
		system: "",
		content: "Hi.",
		model: { provider: text, model: "faux-1" },
	});
	const done = await second.next((frame) => frame.id === "r1" && (frame.t === "done" || frame.t === "failed"));
	assert.equal(done.t, "done");
	assert.equal(done.text, "Still here.");

	await asOwner(async (ctx) => {
		const workspace = await ctx.get(Workspace, { workspace: pi as never });
		try {
			const move = withTicks(workspace, "move");
			assert.ok(move);
			await move.archiveWorkspace({ workspace: secondReady.session as never, archived: true }, ctx);
		} finally {
			workspace.release();
		}
	});
	second.close();
	await second.closed();
	const third = new AppSocket(token);
	const thirdReady = await hello(third, "Sketch");
	assert.notEqual(thirdReady.session, firstReady.session);

	const signIn = token.slice(0, token.indexOf(".")) as SignInId;
	await asOwner(async (ctx) => {
		const mine = await ctx.get(MySignIns, {});
		try {
			assert.equal(await mine.revoke({ signIn }, ctx), true);
		} finally {
			mine.release();
		}
	});
	const close = await third.closed();
	assert.equal(close.code, 1008);
	assert.match(close.reason, /sign-in/);
});
