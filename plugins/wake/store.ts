// The routines' store: a row per routine, every change a transaction of its own. Server code of this plugin only: it
// checks no caller.
import {
	arr,
	bool,
	eq,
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
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Routine, RoutineId, Run } from "./contract.ts";
import { wakePlugin } from "./plugin.ts";
import { byHand, dueAt, ended, resumed } from "./rules.ts";
import { Schedule } from "./schedule.ts";

const Row = obj({ thing: RoutineId, workspace: WorkspaceId, routine: Routine });
const Of = obj({ thing: RoutineId });

export const Routines = wakePlugin.local("routines", {
	version: 1,
	params: {},
	members: {
		rows: queries(Row, { one: Of }),
		all: method(obj({}), arr(Row)),
		put: method(Row),
		clear: method(Of),
		change: method(obj({ thing: RoutineId, instruction: opt(str()), schedule: opt(Schedule), now: int() })),
		setPaused: method(obj({ thing: RoutineId, paused: bool(), now: int() })),
		/** Takes a due time in; answers the run to send, if it made one. */
		due: method(obj({ thing: RoutineId, id: str(), now: int() }), nullable(Run)),
		/** Starts a run by hand; `null` while one is under way. */
		byHand: method(obj({ thing: RoutineId, id: str(), now: int() }), nullable(Run)),
		sent: method(obj({ thing: RoutineId, id: str(), now: int() })),
		/** Ends run `id`, if it is the one under way. */
		end: method(
			obj({
				thing: RoutineId,
				id: str(),
				state: oneOf("done", "failed", "stopped", "unfinished"),
				said: str(),
				now: int(),
			}),
		),
	},
});

const Rows = wakePlugin.table("routines", {
	version: 1,
	columns: { thing: RoutineId, workspace: WorkspaceId, routine: json(Routine, { version: 1 }) },
	key: ["thing"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Routines, (_params, self) => {
		const rows = self.table(Rows);
		type Ctx = Parameters<typeof self.tx>[1];
		/** Changes `thing`'s routine in one transaction; one that is gone, or unchanged, is left alone. */
		const change = <T>(thing: RoutineId, fn: (routine: Routine) => readonly [Routine, T], none: T, ctx: Ctx) =>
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
				{ one: ({ thing }: { thing: RoutineId }) => query(Rows).where((row) => eq(row.thing, thing)) },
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
			change: ({ thing, instruction, schedule, now }, ctx) =>
				change(
					thing,
					(routine) => {
						const next = { ...routine, instruction: instruction ?? routine.instruction };
						return [schedule === undefined ? next : resumed({ ...next, schedule }, now), null];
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
			sent: ({ thing, id, now }, ctx) =>
				change(
					thing,
					(routine) => [
						routine.running?.id === id && routine.running.state === "sending"
							? { ...routine, running: { ...routine.running, state: "waiting" as const, sent: now } }
							: routine,
						null,
					],
					null,
					ctx,
				),
			end: ({ thing, id, state, said, now }, ctx) =>
				change(
					thing,
					(routine) => [routine.running?.id === id ? ended(routine, state, said, now) : routine, null],
					null,
					ctx,
				),
		};
	});
}
