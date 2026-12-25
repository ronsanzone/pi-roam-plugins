// The coordinators' store: a row per coordinator thing, its board one value, every change a transaction of its own.
// Server code of this plugin only: it checks no caller.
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
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Board, CoordinatorId, Outgoing, Worker } from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";
import { batched, withNews } from "./rules.ts";

const Row = obj({ thing: CoordinatorId, workspace: WorkspaceId, board: Board });
const Of = obj({ thing: CoordinatorId });
const FactsSchema = obj({
	run: oneOf("idle", "busy", "failed", "stopped"),
	busy: int(),
	answeredAt: int(),
	touchedAt: int(),
});

export const Coordinators = projectsPlugin.local("coordinators", {
	version: 1,
	params: {},
	members: {
		rows: queries(Row, { one: Of }),
		all: method(obj({}), arr(Row)),
		read: method(Of, nullable(Row)),
		put: method(Row),
		clear: method(Of),
		setCoordinator: method(obj({ thing: CoordinatorId, session: SessionId })),
		setLimit: method(obj({ thing: CoordinatorId, limit: int() })),
		addWorker: method(obj({ thing: CoordinatorId, worker: Worker })),
		/** Queues a message for a worker; one with that id queued or sent by the same call is not queued twice. */
		queue: method(obj({ thing: CoordinatorId, session: SessionId, message: Outgoing })),
		stopping: method(obj({ thing: CoordinatorId, session: SessionId, on: bool() })),
		sent: method(obj({ thing: CoordinatorId, session: SessionId, id: str() })),
		takeNews: method(obj({ thing: CoordinatorId, session: SessionId, facts: FactsSchema, said: str(), now: int() })),
		/** Puts the news into one batch, unless one is still being sent; answers the batch to send. */
		batch: method(obj({ thing: CoordinatorId, id: str(), now: int() }), nullable(Outgoing)),
		batchSent: method(obj({ thing: CoordinatorId, id: str() })),
	},
});

const Rows = projectsPlugin.table("coordinators", {
	version: 1,
	columns: { thing: CoordinatorId, workspace: WorkspaceId, board: json(Board, { version: 1 }) },
	key: ["thing"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Coordinators, (_params, self) => {
		const rows = self.table(Rows);
		type Scope = Parameters<Parameters<typeof self.tx>[0]>[0];
		type Ctx = Parameters<typeof self.tx>[1];
		/** Changes the board of `thing` in one transaction; one that is gone, or unchanged, is left alone. */
		const change = <T>(thing: CoordinatorId, fn: (board: Board) => readonly [Board, T], none: T, ctx: Ctx) =>
			self.tx(async (tx: Scope) => {
				const row = await tx.get(rows, { thing });
				if (row === undefined) return none;
				const [board, answer] = fn(row.board);
				if (board !== row.board) tx.update(rows, { thing }, { board });
				return answer;
			}, ctx);
		const worker = (board: Board, session: SessionId, fn: (worker: Worker) => Worker): Board => ({
			...board,
			workers: board.workers.map((each) => (each.session === session ? fn(each) : each)),
		});
		return {
			rows: self.queries(
				rows,
				{ map: (row) => row, reads: ["thing", "workspace", "board"] },
				{ one: ({ thing }: { thing: CoordinatorId }) => query(Rows).where((row) => eq(row.thing, thing)) },
			),
			all: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = [];
					for await (const row of tx.rows(rows, query(Rows))) found.push(row);
					return found;
				}, ctx),
			read: ({ thing }, ctx) => self.tx(async (tx) => (await tx.get(rows, { thing })) ?? null, ctx),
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
			setCoordinator: ({ thing, session }, ctx) =>
				change(thing, (board) => [{ ...board, coordinator: session }, null], null, ctx),
			setLimit: ({ thing, limit }, ctx) => change(thing, (board) => [{ ...board, limit }, null], null, ctx),
			addWorker: ({ thing, worker: added }, ctx) =>
				change(thing, (board) => [{ ...board, workers: [...board.workers, added] }, null], null, ctx),
			queue: ({ thing, session, message }, ctx) =>
				change(
					thing,
					(board) => [
						worker(board, session, (each) =>
							each.outgoing.some(({ id }) => id === message.id)
								? each
								: { ...each, awaiting: true, outgoing: [...each.outgoing, message] },
						),
						null,
					],
					null,
					ctx,
				),
			stopping: ({ thing, session, on }, ctx) =>
				change(thing, (board) => [worker(board, session, (each) => ({ ...each, stopping: on })), null], null, ctx),
			sent: ({ thing, session, id }, ctx) =>
				change(
					thing,
					(board) => [
						worker(board, session, (each) => ({
							...each,
							outgoing: each.outgoing.filter((message) => message.id !== id),
						})),
						null,
					],
					null,
					ctx,
				),
			takeNews: ({ thing, session, facts, said, now }, ctx) =>
				change(thing, (board) => [withNews(board, session, facts, said, now), null], null, ctx),
			batch: ({ thing, id, now }, ctx) =>
				change<Outgoing | null>(
					thing,
					(board) => {
						if (board.batch !== null) return [board, board.batch];
						const next = batched(board, id, now);
						return [next, next.batch];
					},
					null,
					ctx,
				),
			batchSent: ({ thing, id }, ctx) =>
				change(thing, (board) => [board.batch?.id === id ? { ...board, batch: null } : board, null], null, ctx),
		};
	});
}
