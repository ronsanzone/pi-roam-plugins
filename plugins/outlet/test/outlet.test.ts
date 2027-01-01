// The outlet end to end on a real Pi: pairing and its card's owner rule, hello and its session, complete with text and
// a forced tool, ask with the app's tool called in the middle, stop, a dropped and a new socket, and a revoked sign-in.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	type SignInId,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess, Things, WebSocket as WsClient } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentConversation, AgentKind, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { OutletKind, Pairing } from "../contract.ts";
import { isLoopbackAddress, pairFrom } from "../server.ts";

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
let providerPlugin: string;

async function install(): Promise<void> {
	for (const name of await readdir(ROOT)) {
		if (/\.(tsx?|json|css)$/.test(name)) await cp(join(ROOT, name), join(folder, "plugin", name));
	}
	providerPlugin = join(folder, "provider");
	await cp(TEST_MODEL_PROVIDER, providerPlugin, { recursive: true });
	const contractPath = join(providerPlugin, "contract.ts");
	const contract = await readFile(contractPath, "utf8");
	await writeFile(contractPath, contract.replace("max: 10_000", "max: 200_000"));
	const workerPath = join(providerPlugin, "worker.ts");
	let worker = await readFile(workerPath, "utf8");
	worker = worker.replace(
		'fauxToolCall,\n} from "@earendil-works/pi-roam/v1/worker";',
		'fauxToolCall,\n\tlazyStream,\n} from "@earendil-works/pi-roam/v1/worker";',
	);
	worker = worker.replace(
		`			const script = JSON.parse(options?.env?.[SCRIPT_ENV] ?? '["ok"]') as string[];
			const answered = context.messages.filter(({ role }) => role === "assistant").length;
			faux.setResponses([answerOf(script[Math.min(answered, script.length - 1)] ?? "ok")]);
			return faux.provider.streamSimple(model, context, options);`,
		`			const script = JSON.parse(options?.env?.[SCRIPT_ENV] ?? '["ok"]') as string[];
			const answered = context.messages.filter(({ role }) => role === "assistant").length;
			const chosen = script[Math.min(answered, script.length - 1)] ?? "ok";
			const delayed = /^\\u0001delay (\\d+) /.exec(chosen);
			if (delayed !== null) {
				const ms = Number(delayed[1]);
				const rest = chosen.slice(delayed[0].length);
				return lazyStream(model, async () => {
					await new Promise((resolve) => setTimeout(resolve, ms));
					faux.setResponses([answerOf(rest)]);
					return faux.provider.streamSimple(model, context, options);
				});
			}
			faux.setResponses([answerOf(chosen)]);
			return faux.provider.streamSimple(model, context, options);`,
	);
	await writeFile(workerPath, worker);
}

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "outlet-")));
	await install();
	// Admits two outside names, as the plugin for `tailscale serve` does on the person's Pi.
	const hosts = join(folder, "hosts");
	await mkdir(hosts);
	await writeFile(
		join(hosts, "plugin.json"),
		JSON.stringify({ name: "test.hosts", version: "0.1.0", title: "Hosts", description: "Two outside names." }),
	);
	await writeFile(
		join(hosts, "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
export default defineFacet((host) => {
	contribute(host, plugin("test.hosts").id("hosts"), (self) => {
		self.contribute(Http, self.derive([], () => ({ hosts: ["mini.tail1.ts.net:10000", "pi.example.com"] })));
	});
});`,
	);
	t = await testServer({ plugins: [join(folder, "plugin"), hosts], shipped: [providerPlugin] }, context);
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

const delayed = (ms: number, answer: string): string => `\u0001delay ${ms} ${answer}`;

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

function flattenStrings(value: unknown, into: string[]): void {
	if (typeof value === "string") {
		into.push(value);
		return;
	}
	if (Array.isArray(value)) {
		for (const item of value) flattenStrings(item, into);
		return;
	}
	if (typeof value === "object" && value !== null) {
		for (const item of Object.values(value)) flattenStrings(item, into);
	}
}

async function transcriptStrings(session: string): Promise<string[]> {
	const items = await asServer(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: session as SessionId, conversation: ROOT_MAIN });
		try {
			const read = withTicks(feed, "read");
			assert.ok(read);
			const page = await read.entries({ limit: 100, order: "descending" }, ctx);
			return page.items as unknown[];
		} finally {
			feed.release();
		}
	});
	const out: string[] = [];
	flattenStrings(items, out);
	return out;
}

async function waitForTranscript(session: string, needle: string, timeoutMs = 5_000): Promise<string[]> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const strings = await transcriptStrings(session);
		if (strings.some((text) => text.includes(needle))) return strings;
		if (Date.now() > deadline) throw new Error(`transcript never had ${JSON.stringify(needle)}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

it("only loopback pairs, one waiting pair per app, and only an owner allows", async () => {
	assert.equal(isLoopbackAddress("127.0.0.1"), true);
	assert.equal(isLoopbackAddress("::1"), true);
	assert.equal(isLoopbackAddress("10.0.0.2"), false);
	const headers = new Headers({ "tailscale-user-login": "me@example.com" });
	const remote = { kind: "remote", host: "mini.tail1.ts.net:10000" } as const;
	assert.deepEqual(pairFrom({ provenance: { kind: "local" }, remoteAddress: "127.0.0.1", headers }), { kind: "here" });
	assert.equal(pairFrom({ provenance: { kind: "local" }, remoteAddress: "10.0.0.2", headers }), undefined);
	assert.equal(pairFrom({ provenance: remote, remoteAddress: "10.0.0.2", headers }), undefined);
	assert.equal(
		pairFrom({
			provenance: { kind: "relayed", relay: "radius", origin: "https://x.ts.net" },
			remoteAddress: "127.0.0.1",
			headers,
		}),
		undefined,
	);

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

it("an app tool that does not answer times out", async () => {
	const provider = await modelProvider([callAnswer("glow", { color: "amber" }), "It timed out."], "Slow");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	const ready = await hello(socket, "Sketch");
	const session = ready.session as string;
	socket.send({ t: "model", provider, model: "faux-1", thinking: "off" });
	process.env.OUTLET_CALL_TIMEOUT_MS = "150";
	try {
		socket.send({ t: "ask", id: "t1", text: "Light it up." });
		const call = await socket.next((frame) => frame.t === "call");
		assert.equal(call.name, "glow");
		const began = Date.now();
		const done = await socket.next((frame) => frame.id === "t1" && (frame.t === "done" || frame.t === "failed"));
		assert.equal(done.t, "done", JSON.stringify(done));
		assert.equal(done.text, "It timed out.");
		assert.ok(Date.now() - began >= 100);
		const strings = await waitForTranscript(session, "It timed out.");
		assert.ok(strings.some((text) => text.includes("The app did not answer glow within 150 ms.")));
	} finally {
		delete process.env.OUTLET_CALL_TIMEOUT_MS;
	}
	socket.close();
});

it("complete names a model not loaded before without changing the session model", async () => {
	const first = await modelProvider(["From the first."], "First");
	const second = await modelProvider(["From the second."], "Second");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	const ready = await hello(socket, "Sketch");
	const initial = (ready.model as { provider: string } | null)?.provider;
	assert.ok(initial === first || initial === second, JSON.stringify(ready));
	const other = initial === first ? second : first;
	const expected = other === first ? "From the first." : "From the second.";

	socket.send({
		t: "complete",
		id: "m1",
		system: "",
		content: "Other.",
		model: { provider: other, model: "faux-1" },
	});
	const done = await socket.next((frame) => frame.id === "m1" && (frame.t === "done" || frame.t === "failed"));
	assert.equal(done.t, "done", JSON.stringify(done));
	assert.equal(done.text, expected);

	socket.send({ t: "complete", id: "m2", system: "", content: "Still default." });
	const same = await socket.next((frame) => frame.id === "m2" && (frame.t === "done" || frame.t === "failed"));
	assert.equal(same.t, "done", JSON.stringify(same));
	assert.equal(same.text, initial === first ? "From the first." : "From the second.");
	socket.close();
});

it("complete streams and returns 60 KB of tool arguments", async () => {
	const blob = "x".repeat(60 * 1024);
	const drawing = await modelProvider([callAnswer("draw", { shape: "circle", blob })], "Big args");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	await hello(socket, "Sketch");
	socket.send({
		t: "complete",
		id: "big1",
		system: "Draw.",
		content: "Draw a circle with a large label.",
		model: { provider: drawing, model: "faux-1" },
		tool: {
			name: "draw",
			description: "Draws a shape.",
			parameters: { type: "object", properties: { shape: { type: "string" }, blob: { type: "string" } } },
		},
	});
	let args = "";
	for (;;) {
		const frame = await socket.next((each) => each.id === "big1");
		if (frame.t === "delta") {
			assert.equal(frame.kind, "args");
			args += String(frame.text);
			continue;
		}
		assert.equal(frame.t, "done", JSON.stringify(frame));
		const returned = frame.args as { shape: string; blob: string };
		assert.equal(returned.shape, "circle");
		assert.equal(returned.blob.length, blob.length);
		const parsed = JSON.parse(args) as { shape: string; blob: string };
		assert.equal(parsed.shape, "circle");
		assert.equal(parsed.blob.length, blob.length);
		break;
	}
	socket.close();
});

it("two completes run at once on one socket", async () => {
	const first = await modelProvider([delayed(200, "First answer.")], "Together One");
	const second = await modelProvider([delayed(200, "Second answer.")], "Together Two");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	await hello(socket, "Sketch");
	socket.send({
		t: "complete",
		id: "c1",
		system: "",
		content: "One.",
		model: { provider: first, model: "faux-1" },
	});
	socket.send({
		t: "complete",
		id: "c2",
		system: "",
		content: "Two.",
		model: { provider: second, model: "faux-1" },
	});
	const streamed = { c1: "", c2: "" };
	const done = new Set<string>();
	while (done.size < 2) {
		const frame = await socket.next((each) => each.id === "c1" || each.id === "c2");
		const id = frame.id as "c1" | "c2";
		if (frame.t === "delta") {
			assert.equal(frame.kind, "text");
			streamed[id] += String(frame.text);
			continue;
		}
		assert.equal(frame.t, "done", JSON.stringify(frame));
		assert.equal(frame.text, id === "c1" ? "First answer." : "Second answer.");
		assert.equal(streamed[id], frame.text);
		done.add(id);
	}
	socket.close();
});

it("an app's tool result carries its answer, JSON, nothing and errors to the agent", async () => {
	const calls = [0, 1, 2, 3, 4, 5, 6].map((color) => callAnswer("glow", { color: String(color) }));
	const provider = await modelProvider([...calls, "Heard all of it."], "Answers");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	const ready = await hello(socket, "Sketch");
	const session = ready.session as string;
	socket.send({ t: "model", provider, model: "faux-1", thinking: "off" });
	socket.send({ t: "ask", id: "a1", text: "Check the answers." });
	const replies = [
		(call: string) => ({ t: "result", call, ok: "a string answer" }),
		(call: string) => ({ t: "result", call, ok: { kind: "map", lights: [1, 2] } }),
		(call: string) => ({ t: "result", call }),
		(call: string) => ({ t: "result", call, error: "The lamp is not connected." }),
		(call: string) => ({ t: "result", call, ok: "x".repeat(110_000) }),
		(call: string) => ({ t: "result", call, ok: false }),
		(call: string) => ({ t: "result", call, ok: null }),
	];
	let answered = 0;
	for (;;) {
		const frame = await socket.next(
			(each) => each.t === "call" || (each.id === "a1" && (each.t === "done" || each.t === "failed")),
		);
		if (frame.t === "call") {
			assert.ok(answered < replies.length);
			socket.send(replies[answered]!(String(frame.call)));
			answered++;
			continue;
		}
		assert.equal(frame.t, "done", JSON.stringify(frame));
		assert.equal(frame.text, "Heard all of it.");
		break;
	}
	assert.equal(answered, 7);
	const strings = await waitForTranscript(session, "Heard all of it.");
	assert.ok(strings.includes("a string answer"));
	assert.ok(strings.includes('{"kind":"map","lights":[1,2]}'));
	assert.ok(strings.includes("done"));
	assert.ok(strings.includes("false"));
	assert.ok(strings.includes("null"));
	assert.ok(strings.some((text) => text.includes("The lamp is not connected.")));
	const big = strings.find((text) => text.startsWith("xxxxx"));
	assert.ok(big);
	assert.ok(Buffer.byteLength(big, "utf8") <= 100 * 1024);
	assert.ok(big.includes("[answer cut at 100 KB]"));
	socket.close();
});

it("a complete runs while an ask waits for its app tool", async () => {
	const asking = await modelProvider([callAnswer("glow", { color: "amber" }), "Ask finished."], "Ask While");
	const other = await modelProvider(["Complete in between."], "Complete While");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	await hello(socket, "Sketch");
	socket.send({ t: "model", provider: asking, model: "faux-1", thinking: "off" });
	socket.send({ t: "ask", id: "a1", text: "Light it up." });
	const call = await socket.next((frame) => frame.t === "call");
	assert.equal(call.name, "glow");
	socket.send({
		t: "complete",
		id: "c1",
		system: "",
		content: "Say something meanwhile.",
		model: { provider: other, model: "faux-1" },
	});
	const done = await socket.next((frame) => frame.id === "c1" && (frame.t === "done" || frame.t === "failed"));
	assert.equal(done.t, "done", JSON.stringify(done));
	assert.equal(done.text, "Complete in between.");
	assert.equal(
		socket.frames.some((frame) => frame.id === "a1" && frame.t === "done"),
		false,
	);
	socket.send({ t: "result", call: call.call, ok: "lit" });
	const asked = await socket.next((frame) => frame.id === "a1" && (frame.t === "done" || frame.t === "failed"));
	assert.equal(asked.t, "done", JSON.stringify(asked));
	assert.equal(asked.text, "Ask finished.");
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

it("answers unusable frames with failed, and takes numeric ids as strings", async () => {
	const provider = await modelProvider(["Numeric."], "Numeric");
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	await socket.open();
	socket.send({ t: "hello", app: "Sketch", version: "1.0.0", folder, tools: "not-an-array" });
	const badHello = await socket.next((frame) => frame.t === "failed");
	assert.equal(badHello.id, "");
	assert.match(String(badHello.why), /tools array/i);

	await hello(socket, "Sketch");
	socket.send({ t: "bogus", id: 42 });
	const unknown = await socket.next((frame) => frame.t === "failed" && frame.id === "42");
	assert.match(String(unknown.why), /Unknown frame type/);
	socket.send({ t: "complete", id: 7, system: "" });
	const noContent = await socket.next((frame) => frame.t === "failed" && frame.id === "7");
	assert.match(String(noContent.why), /content/);
	socket.send({ t: "complete", id: "", system: "", content: "Hi." });
	const noId = await socket.next((frame) => frame.t === "failed" && frame.id === "");
	assert.match(String(noId.why), /id/);
	socket.send({ t: "ask", id: 8, text: "" });
	const noText = await socket.next((frame) => frame.t === "failed" && frame.id === "8");
	assert.match(String(noText.why), /text/);
	socket.send({ t: "stop" });
	const noStop = await socket.next((frame) => frame.t === "failed" && frame.id === "");
	assert.match(String(noStop.why), /stop.*id/i);

	socket.send({
		t: "complete",
		id: 9,
		system: "",
		content: "Hi.",
		model: { provider, model: "faux-1" },
	});
	const done = await socket.next((frame) => frame.id === "9" && (frame.t === "done" || frame.t === "failed"));
	assert.equal(done.t, "done", JSON.stringify(done));
	assert.equal(done.id, "9");
	assert.equal(done.text, "Numeric.");
	socket.close();
});

it("an ask whose socket drops keeps running in the session, and a new socket gets the same session", async () => {
	const provider = await modelProvider(
		[callAnswer("glow", { color: "amber" }), "Finished after the drop."],
		"Dropped",
	);
	const token = await tokenFor("Sketch");
	const first = new AppSocket(token);
	const ready = await hello(first, "Sketch");
	const session = ready.session as string;
	first.send({ t: "model", provider, model: "faux-1", thinking: "off" });
	first.send({ t: "ask", id: "a1", text: "Attend to the map." });
	const call = await first.next((frame) => frame.t === "call");
	assert.equal(call.name, "glow");
	first.close();
	await first.closed();

	const second = new AppSocket(token);
	const again = await hello(second, "Sketch");
	assert.equal(again.session, session);
	const strings = await waitForTranscript(session, "Finished after the drop.");
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(
		second.frames.some((frame) => frame.id === "a1"),
		false,
	);
	assert.ok(strings.some((text) => text.includes("Attend to the map.")));
	second.close();
});

it("an app that starts again and counts its questions from one again gets every answer", async () => {
	const provider = await modelProvider(["First answer.", "Second answer."], "Restart");
	const token = await tokenFor("Sketch");
	for (const want of ["First answer.", "Second answer."]) {
		const socket = new AppSocket(token);
		await hello(socket, "Sketch");
		socket.send({ t: "model", provider, model: "faux-1", thinking: "off" });
		socket.send({ t: "ask", id: "1", text: "What is this?" });
		const done = await socket.next((frame) => (frame.t === "done" || frame.t === "failed") && frame.id === "1");
		assert.equal(done.t, "done");
		assert.equal(done.text, want);
		socket.close();
		await socket.closed();
	}
});

/** A request as `tailscale serve` passes it on: over loopback, by the machine's outside name. */
function outside(
	host: string,
	path: string,
	login: string | undefined,
	body?: object,
): Promise<{ status: number; json: Record<string, unknown> }> {
	return new Promise((resolve, reject) => {
		const headers: Record<string, string> = { host, "content-type": "application/json" };
		if (login !== undefined) headers["tailscale-user-login"] = login;
		const req = httpRequest(
			{
				host: "127.0.0.1",
				port: t.port,
				path: `/x/ronsanzone.outlet/pair${path}`,
				method: body ? "POST" : "GET",
				headers,
			},
			(res) => {
				let text = "";
				res.on("data", (part) => {
					text += String(part);
				});
				res.on("end", () => {
					let json: Record<string, unknown> = {};
					try {
						json = JSON.parse(text);
					} catch {}
					resolve({ status: res.statusCode ?? 0, json });
				});
			},
		);
		req.on("error", reject);
		req.end(body ? JSON.stringify(body) : undefined);
	});
}

it("an app on another device pairs over Tailscale only, beside this machine's, and its agent works nowhere here", async () => {
	const mini = "mini.tail1.ts.net:10000";
	const ask = { app: "Sketch", device: "Laptop" };
	assert.equal((await outside(mini, "", undefined, ask)).status, 403);
	assert.equal((await outside("pi.example.com", "", "me@example.com", ask)).status, 403);
	assert.equal((await outside(mini, "", "me@example.com", { app: "Sketch" })).status, 400);

	const here = await tokenFor("Sketch");
	const made = await outside(mini, "", "me@example.com", ask);
	assert.equal(made.status, 200);
	await asOwner(async (ctx) => {
		const pairing = await ctx.get(Pairing, {});
		try {
			const waiting = await until(pairing.waiting, (rows) => rows.length > 0, ctx);
			assert.deepEqual(waiting, [
				{ pair: made.json.pair, app: "Sketch on Laptop", code: made.json.code, login: "me@example.com" },
			]);
		} finally {
			pairing.release();
		}
	});
	await allow(made.json.pair as string);
	assert.equal((await outside(mini, `/${made.json.pair}`, undefined)).status, 403);
	const there = (await outside(mini, `/${made.json.pair}`, "me@example.com")).json.token as string;

	const provider = await modelProvider(["Hello."], "Devices");
	const local = new AppSocket(here);
	const mine = await hello(local, "Sketch");
	const far = new AppSocket(there);
	await far.open();
	far.send({ t: "hello", app: "Sketch", version: "1", folder, device: "Laptop", tools: [GLOW] });
	const ready = await far.next((frame) => frame.t === "ready");
	assert.notEqual(ready.session, mine.session);
	const placeOf = (session: unknown) =>
		asOwner(async (ctx) => {
			const access = await ctx.get(SessionAccess, {
				session: session as SessionId,
				callerKey: callerKey({ kind: "person", person: owner.person } as never),
			});
			const answer = await until(access.answer, (value) => value !== undefined, ctx);
			const agent = await ctx.get(AgentKind.contract, {
				workspace: session as SessionId,
				thing: answer!.agentThing,
			});
			try {
				return (await until(agent.location, (value) => value !== undefined, ctx)) ?? null;
			} finally {
				agent.release();
				access.release();
			}
		});
	assert.equal(await placeOf(ready.session), null);
	assert.equal((await placeOf(mine.session))?.folder, folder);

	far.send({ t: "model", provider, model: "faux-1", thinking: "off" });
	far.send({ t: "ask", id: "1", text: "Hi" });
	assert.equal((await far.next((frame) => frame.t === "done" || frame.t === "failed")).text, "Hello.");
	local.close();
	far.close();
});

it("an app tool call with no app connected says no app is connected", async () => {
	const token = await tokenFor("Sketch");
	const socket = new AppSocket(token);
	const ready = await hello(socket, "Sketch");
	const session = ready.session as string;
	socket.close();
	await socket.closed();

	const thing = await asOwner(async (ctx) => {
		const things = await ctx.get(ThingsList, {
			workspace: session as never,
			kind: OutletKind.name,
			from: "",
		});
		try {
			const listed = await things.list.watch(ctx);
			try {
				const row = listed.value.rows.find((each) => each.kind === OutletKind.name && !each.hidden);
				assert.ok(row, JSON.stringify(listed.value.rows));
				return row.thing;
			} finally {
				await listed.stop();
			}
		} finally {
			things.release();
		}
	});
	const worker = await t.client(
		{ kind: "worker", session: session as SessionId } as Parameters<TestServer["client"]>[0],
		context,
	);
	const result = await worker.root(async (ctx) => {
		const outlet = await ctx.get(OutletKind.contract, { workspace: session as never, thing });
		try {
			const call = outlet.call;
			assert.ok(call);
			return await call({ tool: "glow", args: { color: "amber" } }, ctx);
		} finally {
			outlet.release();
		}
	}, context);
	assert.deepEqual(result, { error: "No app is connected to this session." });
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
