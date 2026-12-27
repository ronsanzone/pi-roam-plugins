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
import { Automation, type CodeResult, Defined, Json, Prompt, RoutineId, Run } from "./contract.ts";
import { RoutineV1 } from "./contract-v1.ts";
import { wakePlugin } from "./plugin.ts";
import { byHand, dueAt, fromV1, resumed, settled } from "./rules.ts";

export const Row = obj({ thing: RoutineId, workspace: WorkspaceId, routine: Automation });
export type Row = Static<typeof Row>;
const Of = obj({ thing: RoutineId });
/** What a person or an agent sets of an automation. */
const Definition = obj({ ...Defined, state: opt(Json) });

export const Routines = wakePlugin.local("routines", {
	version: 2,
	params: {},
	members: {
		rows: queries(Row, { one: Of, every: obj({}) }),
		all: method(obj({}), arr(Row)),
		put: method(Row),
		clear: method(Of),
		/** Writes what a change left of the automation; its runs and history stay as they are by then. */
		change: method(obj({ thing: RoutineId, to: Definition, rescheduled: bool(), now: int() })),
		setPaused: method(obj({ thing: RoutineId, paused: bool(), now: int() })),
		/** Takes a due time in; answers the run to send, if it made one. */
		due: method(obj({ thing: RoutineId, id: str(), now: int() }), nullable(Run)),
		/** Starts a run by hand; `null` while one is under way. */
		byHand: method(obj({ thing: RoutineId, id: str(), now: int() }), nullable(Run)),
		/** Takes in what run `id` came to, if it is the one under way. */
		end: method(
			obj({
				thing: RoutineId,
				id: str(),
				state: oneOf("done", "failed", "stopped", "unfinished"),
				said: str(),
				conversation: nullable(str()),
				result: opt(obj({ state: opt(Json), done: opt(bool()), send: opt(Prompt) })),
				now: int(),
			}),
		),
	},
});

export const RowsV1 = wakePlugin.table("routines", {
	version: 1,
	columns: { thing: RoutineId, workspace: WorkspaceId, routine: json(RoutineV1, { version: 1 }) },
	key: ["thing"],
});
const Rows = evolveTable(RowsV1, (t) =>
	t.json("routine", json(Automation, { version: 2, migrate: (old) => fromV1(old as RoutineV1) })),
);

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Routines, (_params, self) => {
		const rows = self.table(Rows);
		type Ctx = Parameters<typeof self.tx>[1];
		/** Changes `thing`'s routine in one transaction; one that is gone, or unchanged, is left alone. */
		const change = <T>(thing: RoutineId, fn: (routine: Automation) => readonly [Automation, T], none: T, ctx: Ctx) =>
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
					one: ({ thing }: { thing: RoutineId }) => query(Rows).where((row) => eq(row.thing, thing)),
					every: (_args: Record<never, never>) => query(Rows),
				},
			),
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
			end: ({ thing, id, now, result, ...outcome }, ctx) =>
				change(
					thing,
					(routine) => [
						routine.running?.id === id
							? settled(routine, { ...outcome, result: result as CodeResult | undefined }, now)
							: routine,
						null,
					],
					null,
					ctx,
				),
		};
	});
}
