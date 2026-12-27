// What version 0.1 stored comes along.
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
import { RoutineId, RoutineKind } from "../contract.ts";
import { type RoutineV1, RoutineV1 as RoutineV1Schema } from "../contract-v1.ts";
import { wakePlugin } from "../plugin.ts";
import { Routines, RowsV1, serveStore } from "../store.ts";

const OldStore = wakePlugin.local("routines", {
	version: 1,
	params: {},
	members: { put: method(obj({ thing: RoutineId, workspace: WorkspaceId, routine: RoutineV1Schema })) },
});
const oldFacet = defineFacet((host: import("@earendil-works/pi-roam/v1").FacetHost<PiRoamPrincipal>) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(RowsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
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

it("keeps a routine's instruction, times, history and a run under way", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "wake-")), "store.db");
	const thing = ids.thing("r", RoutineKind);
	const workspace = "w" as WorkspaceId;
	const run = { id: "a", due: 1, at: 2, sent: 3, manual: false, said: "Hi.", ended: 4 };
	const routine: RoutineV1 = {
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
	await on(path, oldFacet, async (host) => {
		await (await host.get(OldStore, {}, context)).put({ thing, workspace, routine }, context);
	});
	await on(
		path,
		defineFacet((host) => serveStore(host as never)),
		async (host) => {
			const [row] = await (await host.get(Routines, {}, context)).all({}, context);
			const now = row!.routine;
			assert.deepEqual(now.action, { kind: "prompt", prompt: "Write the brief.", to: { kind: "session" } });
			assert.deepEqual(now.trigger, { kind: "cron", cron: "5 8 * * 1,5", zone: "America/New_York" });
			assert.deepEqual([now.next, now.paused, now.runs], [99, false, 1]);
			assert.deepEqual([now.running?.id, now.running?.state], ["b", "running"]);
			assert.deepEqual(
				now.history.map(({ id, state, said }) => [id, state, said]),
				[
					["a", "done", "Hi."],
					["z", "missed", "Hi."],
				],
			);
		},
	);
});
