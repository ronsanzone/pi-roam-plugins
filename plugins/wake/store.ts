// The automations' store: a row per automation, every change a transaction of its own. Server code of this plugin only: it
// checks no caller.
import {
	arr,
	bool,
	eq,
	evolveTable,
	type FacetHost,
	int,
	json,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Automation, AutomationId, type CodeResult, Defined, Json, Prompt, Run } from "./contract.ts";
import { wakePlugin } from "./plugin.ts";
import { byHand, dueAt, needsSomeone, resumed, settled } from "./rules.ts";
import { fromV1, fromV2 } from "./stored.ts";
import { RoutineV1 } from "./stored-v1.ts";
import { AutomationV2 } from "./stored-v2.ts";

export const Row = obj({ thing: AutomationId, workspace: WorkspaceId, routine: Automation });
export type Row = Static<typeof Row>;
const Of = obj({ thing: AutomationId });
/** What a person or an agent sets of an automation. */
const Definition = obj({ ...Defined, state: opt(Json) });

export const Automations = wakePlugin.local("routines", {
	version: 3,
	params: {},
	members: {
		rows: queries(Row, { one: Of, every: obj({}) }),
		/** The session that holds what is made on the page, once there is one. */
		shared: method(obj({}), nullable(WorkspaceId)),
		share: method(obj({ workspace: WorkspaceId })),
		all: method(obj({}), arr(Row)),
		read: method(Of, nullable(Row)),
		put: method(Row),
		clear: method(Of),
		/** Writes what a change left of the automation; its runs and history stay as they are by then. */
		change: method(obj({ thing: AutomationId, to: Definition, rescheduled: bool(), now: int() })),
		setPaused: method(obj({ thing: AutomationId, paused: bool(), now: int() })),
		/** Takes a due time in; answers the run to send, if it made one. */
		due: method(obj({ thing: AutomationId, id: str(), now: int() }), nullable(Run)),
		/** Starts a run by hand; `null` while one is under way. */
		byHand: method(obj({ thing: AutomationId, id: str(), now: int() }), nullable(Run)),
		/** Notes where run `id` runs, once it does. */
		began: method(obj({ thing: AutomationId, id: str(), conversation: nullable(str()), entry: nullable(int()) })),
		/** Takes in what run `id` came to, if it is the one under way; answers what is to be told someone. */
		end: method(
			obj({
				thing: AutomationId,
				id: str(),
				state: oneOf("done", "failed", "stopped", "unfinished"),
				said: str(),
				result: opt(obj({ state: opt(Json), done: opt(bool()), send: opt(Prompt) })),
				now: int(),
			}),
			nullable(Automation),
		),
	},
});

export const RowsV1 = wakePlugin.table("routines", {
	version: 1,
	columns: { thing: AutomationId, workspace: WorkspaceId, routine: json(RoutineV1, { version: 1 }) },
	key: ["thing"],
});
export const RowsV2 = evolveTable(RowsV1, (t) =>
	t.json("routine", json(AutomationV2, { version: 2, migrate: (old) => fromV1(old as RoutineV1) })),
);
const Rows = evolveTable(RowsV2, (t) =>
	t.json(
		"routine",
		json(Automation, {
			version: 3,
			// A cell keeps the version it was written in until it is written again.
			migrate: (old, from) => fromV2(from === 1 ? fromV1(old as RoutineV1) : (old as AutomationV2)),
		}),
	),
);

const Shared = wakePlugin.table("shared", {
	version: 1,
	columns: { key: str(), workspace: WorkspaceId },
	key: ["key"],
});
const ONE = { key: "one" };

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Automations, (_params, self) => {
		const rows = self.table(Rows);
		const sharedRow = self.table(Shared);
		type Ctx = Parameters<typeof self.tx>[1];
		/** Changes `thing`'s routine in one transaction; one that is gone, or unchanged, is left alone. */
		const change = <T>(
			thing: AutomationId,
			fn: (routine: Automation) => readonly [Automation, T],
			none: T,
			ctx: Ctx,
		) =>
			self.tx(async (tx) => {
				const row = await tx.get(rows, { thing });
				if (row === undefined) return none;
				const [routine, answer] = fn(row.routine);
				if (routine !== row.routine) tx.update(rows, { thing }, { routine });
				return answer;
			}, ctx);
		return {
			rows: self.queries(
				rows,
				{ map: (row) => row, reads: ["thing", "workspace", "routine"] },
				{
					one: ({ thing }: { thing: AutomationId }) => query(Rows).where((row) => eq(row.thing, thing)),
					every: (_args: Record<never, never>) => query(Rows),
				},
			),
			read: ({ thing }, ctx) => self.tx(async (tx) => (await tx.get(rows, { thing })) ?? null, ctx),
			shared: (_args, ctx) => self.tx(async (tx) => (await tx.get(sharedRow, ONE))?.workspace ?? null, ctx),
			share: ({ workspace }, ctx) =>
				self.tx(async (tx) => {
					tx.put(sharedRow, { ...ONE, workspace });
					return null;
				}, ctx),
			all: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = [];
					for await (const row of tx.rows(rows, query(Rows))) found.push(row);
					return found;
				}, ctx),
			put: (row, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { thing: row.thing })) === undefined) tx.put(rows, row);
					return null;
				}, ctx),
			clear: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { thing });
					return null;
				}, ctx),
			change: ({ thing, to, rescheduled, now }, ctx) =>
				change(
					thing,
					(routine) => {
						const next = { ...routine, ...to, state: to.state === undefined ? routine.state : to.state };
						return [rescheduled ? resumed(next, now) : { ...next, failures: 0 }, null];
					},
					null,
					ctx,
				),
			setPaused: ({ thing, paused, now }, ctx) =>
				change(
					thing,
					(routine) =>
						routine.paused === paused ? [routine, null] : [resumed({ ...routine, paused }, now), null],
					null,
					ctx,
				),
			due: ({ thing, id, now }, ctx) =>
				change<Run | null>(
					thing,
					(routine) => {
						const next = dueAt(routine, id, now);
						return [next, next.running?.id === id ? next.running : null];
					},
					null,
					ctx,
				),
			byHand: ({ thing, id, now }, ctx) =>
				change<Run | null>(
					thing,
					(routine) => {
						if (routine.running !== null) return [routine, null];
						const next = byHand(routine, id, now);
						return [next, next.running];
					},
					null,
					ctx,
				),
			began: ({ thing, id, conversation, entry }, ctx) =>
				change(
					thing,
					(routine) => {
						const { running } = routine;
						if (running?.id !== id || running.conversation === conversation) return [routine, null];
						return [{ ...routine, running: { ...running, conversation, entry } }, null];
					},
					null,
					ctx,
				),
			end: ({ thing, id, now, result, ...outcome }, ctx) =>
				change<Automation | null>(
					thing,
					(routine) => {
						if (routine.running?.id !== id) return [routine, null];
						const next = settled(routine, { ...outcome, result: result as CodeResult | undefined }, now);
						return [next, needsSomeone(routine, next) ? next : null];
					},
					null,
					ctx,
				),
		};
	});
}
