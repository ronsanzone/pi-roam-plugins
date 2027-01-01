// The automations' store: a row per automation, every change a transaction of its own. Server code of this plugin only: it
// checks no caller.
import { randomBytes } from "node:crypto";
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
import { byHand, called, dueAt, isOver, needsSomeone, resumed, settled } from "./rules.ts";
import { fromV1, fromV2, fromV3 } from "./stored.ts";
import { RoutineV1 } from "./stored-v1.ts";
import { AutomationV2 } from "./stored-v2.ts";
import { AutomationV3 } from "./stored-v3.ts";

export const Row = obj({ thing: AutomationId, workspace: WorkspaceId, routine: Automation });
export type Row = Static<typeof Row>;
const Of = obj({ thing: AutomationId });
/** What a person or an agent sets of an automation. */
const Definition = obj({ ...Defined, state: opt(Json) });

export const Automations = wakePlugin.local("routines", {
	version: 4,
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
		/** Its secret name in an address, made when there is none, or with `renew` anew; `null`: it is gone. */
		key: method(obj({ thing: AutomationId, renew: bool() }), nullable(str())),
		/** A call of the address with `key`, kept until its run has ended; what becomes of it, and how many wait. */
		call: method(
			obj({ key: str(), id: str(), now: int(), body: str() }),
			obj({ came: oneOf("queued", "unknown", "paused", "over", "full"), waiting: int() }),
		),
		/** What call `id` brought; `null`: it is gone. */
		body: method(obj({ id: str() }), nullable(str())),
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
// A cell keeps the version it was written in until it is written again.
const toV3 = (old: unknown, from: number): AutomationV3 =>
	from === 3 ? (old as AutomationV3) : fromV2(from === 1 ? fromV1(old as RoutineV1) : (old as AutomationV2));
export const RowsV3 = evolveTable(RowsV2, (t) => t.json("routine", json(AutomationV3, { version: 3, migrate: toV3 })));
/** `key`: the secret in its address; empty until someone asks for that. Left out of every query. */
const Rows = evolveTable(RowsV3, (t) =>
	t
		.add("key", str({ default: "" }))
		.json("routine", json(Automation, { version: 4, migrate: (old, from) => fromV3(toV3(old, from)) }))
		.index("by_key", ["key", "thing"]),
);

/** The calls of addresses that wait for their run, or are in it. */
const Calls = wakePlugin.table("calls", {
	version: 1,
	// The id is a UUIDv7: a thing's calls lie in the order they came.
	columns: { id: str(), thing: AutomationId, at: int(), body: str() },
	key: ["id"],
	indexes: { by_thing: ["thing", "id"] },
});
/** The most that wait for one automation: more is a caller gone wild. */
const CALLS_MAX = 20;

const Shared = wakePlugin.table("shared", {
	version: 1,
	columns: { key: str(), workspace: WorkspaceId },
	key: ["key"],
});
const ONE = { key: "one" };

const rowOf = (row: Row | undefined): Row | null =>
	row === undefined ? null : { thing: row.thing, workspace: row.workspace, routine: row.routine };

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Automations, (_params, self) => {
		const rows = self.table(Rows);
		const sharedRow = self.table(Shared);
		const calls = self.table(Calls);
		type Ctx = Parameters<typeof self.tx>[1];
		type Made<T> = readonly [Automation, T];
		type Call = { readonly id: string; readonly thing: AutomationId; readonly at: number; readonly body: string };
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		const callsOf = (thing: AutomationId) => query(Calls).where((call) => eq(call.thing, thing));
		/**
		 * Writes what became of `thing`, from `was` to `now`, with its calls: a call goes with the end of its run, all go when
		 * it can't be called any more. What waits is always counted, here alone; `came`: a call that this brings.
		 */
		const write = async (tx: Tx, thing: AutomationId, was: Automation, now: Automation, came?: Call) => {
			const event = was.running?.event;
			const ended = event != null && now.running?.event?.id !== event.id ? event.id : undefined;
			if (ended !== undefined) tx.delete(calls, { id: ended });
			if (came !== undefined) tx.put(calls, came);
			let next = now;
			if (now.trigger.kind === "event" && (!isOver(now) || now.running !== null)) {
				// A query sees the calls as they were before this transaction.
				const there = came === undefined ? [] : [came.at];
				for await (const { id, at } of tx.rows(calls, callsOf(thing))) if (id !== ended) there.push(at);
				next = called(now, there.length, Math.min(...there));
			} else if (was.trigger.kind === "event") {
				tx.deleteWhere(calls, (call) => eq(call.thing, thing));
				next = { ...now, waiting: 0 };
			}
			if (next !== was) tx.update(rows, { thing }, { routine: next });
		};
		/** Changes `thing`'s routine in one transaction; one that is gone, or unchanged, is left alone. */
		const change = <T>(
			thing: AutomationId,
			fn: (routine: Automation, tx: Tx) => Made<T> | Promise<Made<T>>,
			none: T,
			ctx: Ctx,
		) =>
			self.tx(async (tx) => {
				const row = await tx.get(rows, { thing });
				if (row === undefined) return none;
				const [routine, answer] = await fn(row.routine, tx);
				if (routine !== row.routine) await write(tx, thing, row.routine, routine);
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
			read: ({ thing }, ctx) => self.tx(async (tx) => rowOf(await tx.get(rows, { thing })), ctx),
			shared: (_args, ctx) => self.tx(async (tx) => (await tx.get(sharedRow, ONE))?.workspace ?? null, ctx),
			share: ({ workspace }, ctx) =>
				self.tx(async (tx) => {
					tx.put(sharedRow, { ...ONE, workspace });
					return null;
				}, ctx),
			all: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = [];
					for await (const row of tx.rows(rows, query(Rows))) found.push(rowOf(row)!);
					return found;
				}, ctx),
			put: (row, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { thing: row.thing })) === undefined) tx.put(rows, { ...row, key: "" });
					return null;
				}, ctx),
			clear: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { thing });
					tx.deleteWhere(calls, (call) => eq(call.thing, thing));
					return null;
				}, ctx),
			change: ({ thing, to, rescheduled, now }, ctx) =>
				change(
					thing,
					(routine) => {
						const same = JSON.stringify(routine.action) === JSON.stringify(to.action);
						const next = {
							...routine,
							...to,
							state: to.state === undefined ? routine.state : to.state,
							waits: same ? routine.waits : null,
						};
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
			key: ({ thing, renew }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { thing });
					if (row === undefined) return null;
					if (row.key !== "" && !renew) return row.key;
					const key = randomBytes(32).toString("base64url");
					tx.update(rows, { thing }, { key });
					return key;
				}, ctx),
			call: ({ key, id, now, body }, ctx) =>
				self.tx(async (tx) => {
					let row: { readonly thing: AutomationId; readonly routine: Automation } | undefined;
					if (key !== "")
						for await (const each of tx.rows(
							rows,
							query(Rows).where((one) => eq(one.key, key)),
						))
							row = each;
					if (row?.routine.trigger.kind !== "event") return { came: "unknown", waiting: 0 };
					const { thing, routine } = row;
					if (isOver(routine, now)) return { came: "over", waiting: 0 };
					if (routine.paused) return { came: "paused", waiting: routine.waiting };
					if (routine.waiting >= CALLS_MAX) return { came: "full", waiting: routine.waiting };
					await write(tx, thing, routine, routine, { id, thing, at: now, body });
					return { came: "queued", waiting: routine.waiting + 1 };
				}, ctx),
			body: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(calls, { id }))?.body ?? null, ctx),
			due: ({ thing, id, now }, ctx) =>
				change<Run | null>(
					thing,
					async (routine, tx) => {
						let event: Run["event"] = null;
						if (routine.trigger.kind === "event")
							for await (const call of tx.rows(calls, callsOf(thing))) event ??= { id: call.id, at: call.at };
						const next = dueAt(routine, id, now, event);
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
