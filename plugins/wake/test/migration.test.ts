// What older versions stored comes along.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type FacetHost,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type Automation, AutomationId, AutomationKind } from "../contract.ts";
import { wakePlugin } from "../plugin.ts";
import { Automations, RowsV1, RowsV2, RowsV3, serveStore } from "../store.ts";
import { fromV1, fromV2 } from "../stored.ts";
import { type RoutineV1, RoutineV1 as RoutineV1Schema } from "../stored-v1.ts";
import { AutomationV2 } from "../stored-v2.ts";
import { AutomationV3 } from "../stored-v3.ts";

const Old = { thing: AutomationId, workspace: WorkspaceId };
/** The store as version `version` had it, able to write a row. */
const OldStore = wakePlugin.local("routines", {
	version: 1,
	params: {},
	members: {
		v3: method(obj({ ...Old, routine: AutomationV3 })),
		v1: method(obj({ ...Old, routine: RoutineV1Schema })),
		v2: method(obj({ ...Old, routine: AutomationV2 })),
	},
});
const oldFacet = (rowsOf: typeof RowsV1 | typeof RowsV2 | typeof RowsV3) =>
	defineFacet((host: FacetHost<PiRoamPrincipal>) => {
		host.serve(OldStore, (_params, self) => {
			const rows = self.table(rowsOf as typeof RowsV2);
			const put = (row: never, ctx: Parameters<typeof self.tx>[1]) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx);
			return {
				v1: (row, ctx) => put(row as never, ctx),
				v2: (row, ctx) => put(row as never, ctx),
				v3: (row, ctx) => put(row as never, ctx),
			};
		});
	});

async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "wake", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

const workspace = "w" as WorkspaceId;
const thing = ids.thing("r", AutomationKind);
const run = { id: "a", due: 1, at: 2, sent: 3, manual: false, said: "Hi.", ended: 4 };
const v1: RoutineV1 = {
	instruction: "Write the brief.",
	schedule: { kind: "days", days: ["fri", "mon"], time: "08:05", zone: "America/New_York" },
	paused: false,
	next: 99,
	running: { ...run, id: "b", state: "waiting", ended: null },
	history: [
		{ ...run, state: "done" },
		{ ...run, id: "z", state: "missed" },
	],
};
const readNow = async (path: string) => {
	let found: Automation | undefined;
	await on(
		path,
		defineFacet((host) => serveStore(host as never)),
		async (host) => {
			const store = await host.get(Automations, {}, context);
			found = (await store.all({}, context))[0]!.routine;
			// Written back whole, it is read the same.
			await store.setPaused({ thing, paused: true, now: 5 }, context);
			await store.setPaused({ thing, paused: false, now: 5 }, context);
			assert.deepEqual((await store.read({ thing }, context))?.routine.history, found.history);
		},
	);
	return found!;
};
const fresh = async () => join(await mkdtemp(join(tmpdir(), "wake-")), "store.db");

it("keeps what version 0.1 stored: the instruction, times, history and a run under way", async () => {
	const path = await fresh();
	await on(path, oldFacet(RowsV1), async (host) => {
		await (await host.get(OldStore, {}, context)).v1({ thing, workspace, routine: v1 }, context);
	});
	const now = await readNow(path);
	assert.deepEqual(now.action, { kind: "prompt", prompt: "Write the brief.", to: { kind: "session" } });
	assert.deepEqual(now.trigger, { kind: "cron", cron: "5 8 * * 1,5", zone: "America/New_York" });
	assert.deepEqual([now.next, now.paused, now.runs, now.running?.id], [99, false, 1, "b"]);
	assert.deepEqual(
		now.history.map(({ id, state, said, missed }) => [id, state, said, missed]),
		[["a", "done", "Hi.", 1]],
	);
});

it("keeps what version 0.3 stored, its skipped and missed runs counted", async () => {
	const path = await fresh();
	const old = { ...run, conversation: "8", send: null };
	const { sent: _sent, ...plain } = old;
	const of = (id: string, state: "done" | "failed" | "skipped" | "missed") => ({ ...plain, id, state });
	const routine = {
		...fromV1(v1),
		action: { kind: "code", code: "return" },
		state: { seen: 3 },
		why: "",
		running: null,
		history: [of("e", "missed"), of("d", "failed"), of("c", "skipped"), of("b", "skipped"), of("a", "done")],
	} as const;
	await on(path, oldFacet(RowsV2), async (host) => {
		await (await host.get(OldStore, {}, context)).v2({ thing, workspace, routine } as never, context);
	});
	const now = await readNow(path);
	assert.deepEqual([now.state, now.missed], [{ seen: 3 }, 1]);
	assert.deepEqual(
		now.history.map(({ id, state, skipped, conversation }) => [id, state, skipped, conversation]),
		[
			["d", "failed", 2, "8"],
			["a", "done", 0, "8"],
		],
	);
});

it("keeps what version 0.5 stored, a run under way with it", async () => {
	const path = await fresh();
	const routine = fromV2(fromV1(v1));
	await on(path, oldFacet(RowsV3), async (host) => {
		await (await host.get(OldStore, {}, context)).v3({ thing, workspace, routine }, context);
	});
	const now = await readNow(path);
	assert.deepEqual([now.waits, now.waiting, now.running?.id, now.running?.event], [null, 0, "b", null]);
	assert.deepEqual(now.history, [{ ...routine.history[0], event: null }]);
});
