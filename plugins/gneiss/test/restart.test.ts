// A reading outlives the Pi it began in: the server and the session's worker go half way, nobody has the map open, and
// what was found is there once. Pi's test model stands in for the models.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callsAnswer,
	ids,
	owner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { Drawings, Reviews } from "../contract.ts";
import { MarksStore } from "../notes.ts";
import type { Findings, Pass } from "../src/model/findings.ts";
import type { Review } from "../src/model/types.ts";
import { desktop } from "./desktop.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let t: TestServer;
let me: PagePerson;
let session: SessionId;
let review: Review;
// biome-ignore lint/suspicious/noExplicitAny: a location is made of ids of two kinds
let at: any;
type Scope = Parameters<Parameters<TestServer["host"]["root"]>[0]>[0];
const server = <T>(work: (ctx: Scope) => Promise<T>) => t.host.root(work, context);
const asMe = async <T>(work: (ctx: Scope) => Promise<T>) =>
	(await t.client(me, context)).root(work as never, context) as Promise<T>;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const kept = () =>
	server(
		async (ctx) =>
			(await (
				await ctx.get(MarksStore, {})
			).findings({ machine: at.machine, place: review.place }, ctx)) as unknown as Findings,
	);
const once = async (what: string, is: (now: Findings, pass: Pass) => boolean) => {
	for (let n = 0; n < 1200; n++) {
		const now = await kept();
		const pass = now.passes.at(-1);
		if (pass && is(now, pass)) return now;
		await pause(25);
	}
	throw new Error(`never ${what}: ${JSON.stringify((await kept()).passes.at(-1)).slice(0, 900)}`);
};

const fault = {
	tool: "finding",
	args: {
		...{ title: "It is a word now", how: "`a10` is read as a number.", fix: "Keep the number.", weight: "ordinary" },
		places: [{ file: "a.ts", line: 11, side: "new", quote: "a10 = 'mine'" }],
	},
};
const verdicts = ["c1", "c2"].map((id) => ({
	tool: "verdict",
	args: {
		id,
		verdict: "holds",
		why: "Nothing turns it back.",
		place: "a.ts:11",
		...(id === "c2" ? { same_as: "c1" } : {}),
	},
}));
const look = callsAnswer([{ tool: "search", args: { pattern: "a10" } }] as never);
const script = [
	look,
	callsAnswer([fault, ...verdicts] as never),
	...Array.from({ length: 8 }, () => look),
	callsAnswer([{ tool: "finish", args: { not_searched: [] } }] as never),
];

before(async () => {
	const { dir } = desktop();
	const plugin = join(await realpath(await mkdtemp(join(tmpdir(), "gneiss-plugin-"))), "pi");
	await mkdir(plugin);
	for (const name of await readdir(ROOT))
		if (/\.(tsx?|json|css)$|^(dist|src)$/.test(name))
			await cp(join(ROOT, name), join(plugin, name), { recursive: true });
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	me = await owner(t, context);
	const pi = (await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx))) as WorkspaceId;
	const make = <T>(kind: never, input: object, workspace: WorkspaceId, name: string) =>
		server(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						kind,
						{ workspace, name, input, by: { kind: "person", person: me.person } } as never,
						ctx,
					)
				).workspace as T,
		);
	const home = await make<WorkspaceId>(Project as never, { folder: ids.folder(dir) }, pi, "Home");
	const provider = await testModelProvider(t, { workspace: home, by: me, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" };
	session = await make<SessionId>(SessionWorkspace as never, { model }, home, "Review");
	const machine = await server(async (ctx) => {
		const list = await ctx.get(ThingsList, {
			...{ workspace: pi, kind: "pi.environments.this-device", from: "" },
		} as never);
		return (await until(list.list, (now) => now.rows.length > 0, ctx)).rows[0]!.thing;
	});
	at = { machine, folder: dir };
	const packed = await asMe(async (ctx) =>
		(await ctx.get(Reviews, { session })).engine({ at, name: "open", args: JSON.stringify([""]) }, ctx),
	);
	review = JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString()).ok.review;
});
after(async () => {
	await t?.close(context);
});
const start = async (pass: string, second = "faux-thinking") => {
	const provider = await asMe(async (ctx) => {
		const models = (await ctx.get(Drawings, { session })) as never as {
			offer(a: object, c: Scope): Promise<unknown>;
		};
		const offer = await models.offer({ at, id: review.id, kind: "first", one: true, wants: "both" }, ctx);
		return (offer as { first: { provider: string } }).first.provider;
	});
	await asMe(async (ctx) => {
		const models = (await ctx.get(Drawings, { session })) as never as {
			readBy(a: object, c: Scope): Promise<unknown>;
		};
		const first = { provider, model: "faux-1" };
		await models.readBy(
			{
				at,
				id: review.id,
				kind: "first",
				one: false,
				wants: "both",
				first,
				second: { provider, model: second },
				pass,
			},
			ctx,
		);
	});
};

it("goes on by itself when Pi restarts half way, and finds nothing twice", { timeout: 90_000 }, async () => {
	await start(crypto.randomUUID());
	await once("half way", (now, pass) => now.findings.length > 0 && pass.readers.some((r) => r.state === "reading"));
	t = await t.restart(context);
	const { passes, findings } = await once("read", (_, pass) => pass.state === "done");
	assert.equal(passes.length, 1);
	assert.deepEqual(
		passes[0]!.readers.map((r) => r.state),
		["done", "done", "done", "done"],
		"who follows effects found none, so nobody checks any",
	);
	assert.equal(findings.length, 2, "one of each reader");
	assert.ok(findings.every((f) => f.check?.verdict === "holds"));
	assert.equal(findings.filter((f) => f.check?.same).length, 1);
});

it("begins one reading once, and no second one beside it", { timeout: 60_000 }, async () => {
	const pass = crypto.randomUUID();
	await start(pass);
	await start(pass);
	await assert.rejects(start(crypto.randomUUID()), /being read already/);
	await asMe(async (ctx) => {
		const models = (await ctx.get(Drawings, { session })) as never as {
			stopReading(a: object, c: Scope): Promise<unknown>;
		};
		await models.stopReading({ pass }, ctx);
	});
	const { passes } = await once("stopped", (_, now) => now.state === "stopped");
	assert.equal(passes.length, 2);
});

it("takes what a reader says from nobody else, and a person's word from no agent", { timeout: 30_000 }, async () => {
	const { findings } = await kept();
	const place = review.place;
	await assert.rejects(
		asMe(async (ctx) =>
			(await ctx.get(Reviews, { session })).passStep(
				{ at, place, pass: "x", found: [], verdicts: [], unseen: [], quiet: true },
				ctx,
			),
		),
		/only readers find/,
	);
	await asMe(async (ctx) =>
		(await ctx.get(Reviews, { session })).decide({ at, place, finding: findings[0]!.id, does: "drop" }, ctx),
	);
	assert.equal((await kept()).findings.find((f) => f.id === findings[0]!.id)!.decided, "dropped");
});
