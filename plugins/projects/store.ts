// The coordinators' store: a row per coordinator thing, its board one value, every change a transaction of its own.
// Server code of this plugin only: it checks no caller.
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
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Batch, CoordinatorId, type Goal, GoalArgs, KeptModel, Offer, Outgoing, Plan, Worker } from "./contract.ts";
import { BoardV1 } from "./contract-v1.ts";
import { PlanV2 } from "./contract-v2.ts";
import { projectsPlugin } from "./plugin.ts";
import { batched, moved, planOf, secondOf, takenOver, withAway, withBack, withNews } from "./rules.ts";

const Row = obj({ thing: CoordinatorId, workspace: WorkspaceId, board: Plan });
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
		/** Writes down the coordinator's first session, and the model it was made with. */
		setCoordinator: method(obj({ thing: CoordinatorId, session: SessionId, model: nullable(KeptModel) })),
		/** Marks that a new coordinator session is being made in place of a deleted one. */
		remaking: method(obj({ thing: CoordinatorId })),
		/** Writes down the coordinator session made in place of a deleted one. */
		takenOver: method(obj({ thing: CoordinatorId, session: SessionId })),
		setLimit: method(obj({ thing: CoordinatorId, limit: int() })),
		addWorker: method(obj({ thing: CoordinatorId, worker: Worker })),
		/** Queues a message for a worker; one with that id queued or sent by the same call is not queued twice. */
		queue: method(obj({ thing: CoordinatorId, session: SessionId, message: Outgoing, now: int() })),
		/** Marks a worker as at work that was seen at work on a run nobody here handed it. */
		atWork: method(obj({ thing: CoordinatorId, session: SessionId, now: int() })),
		stopping: method(obj({ thing: CoordinatorId, session: SessionId, on: bool() })),
		sent: method(obj({ thing: CoordinatorId, session: SessionId, id: str() })),
		/** Takes in what a worker came to: the answers its session has, oldest first, and why its run failed or stopped. */
		takeNews: method(
			obj({
				thing: CoordinatorId,
				session: SessionId,
				facts: FactsSchema,
				answers: arr(obj({ at: int(), said: str(), person: bool() })),
				reason: str(),
				now: int(),
			}),
		),
		/** Lets a worker go whose session a person archived or deleted. */
		away: method(obj({ thing: CoordinatorId, session: SessionId, away: oneOf("archived", "deleted"), now: int() })),
		/** Takes a worker back whose session a person restored. */
		back: method(obj({ thing: CoordinatorId, session: SessionId, now: int() })),
		/** Puts the news into one batch, unless one is still being sent; answers the batch to send. */
		batch: method(
			obj({
				thing: CoordinatorId,
				id: str(),
				now: int(),
				pace: obj({ gather: int(), gap: int(), stall: int(), check: int() }),
			}),
			nullable(Batch),
		),
		/** Makes goal `id`, or changes the fields given. */
		saveGoal: method(obj({ thing: CoordinatorId, goal: GoalArgs, now: int() })),
		setAim: method(obj({ thing: CoordinatorId, aim: str() })),
		note: method(obj({ thing: CoordinatorId, session: SessionId, text: str() })),
		/** Replaces what the coordinator offers. */
		offer: method(obj({ thing: CoordinatorId, offers: arr(Offer) })),
		/** Marks open offers with what the person chose; answers those that were open. */
		choose: method(obj({ thing: CoordinatorId, ids: arr(str()), state: oneOf("started", "dismissed") }), arr(Offer)),
		batchSent: method(obj({ thing: CoordinatorId, id: str() })),
	},
});

/** Version 0.1.0's rows; every version stays here, for stores and backups that have it. */
export const RowsV1 = projectsPlugin.table("coordinators", {
	version: 1,
	columns: { thing: CoordinatorId, workspace: WorkspaceId, board: json(BoardV1, { version: 1 }) },
	key: ["thing"],
});
/** The rows of 0.2.0 to 0.3.1. */
export const RowsV2 = evolveTable(RowsV1, (t) =>
	t.json("board", json(PlanV2, { version: 2, migrate: (old) => secondOf(old as BoardV1) })),
);
const Rows = evolveTable(RowsV2, (t) =>
	t.json("board", json(Plan, { version: 3, migrate: (old) => planOf(old as BoardV1 | PlanV2) })),
);

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Coordinators, (_params, self) => {
		const rows = self.table(Rows);
		type Scope = Parameters<Parameters<typeof self.tx>[0]>[0];
		type Ctx = Parameters<typeof self.tx>[1];
		/** Changes the board of `thing` in one transaction; one that is gone, or unchanged, is left alone. */
		const change = <T>(thing: CoordinatorId, fn: (board: Plan) => readonly [Plan, T], none: T, ctx: Ctx) =>
			self.tx(async (tx: Scope) => {
				const row = await tx.get(rows, { thing });
				if (row === undefined) return none;
				const [board, answer] = fn(row.board);
				if (board !== row.board) tx.update(rows, { thing }, { board });
				return answer;
			}, ctx);
		const worker = (board: Plan, session: SessionId, fn: (worker: Worker) => Worker): Plan => ({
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
			setCoordinator: ({ thing, session, model }, ctx) =>
				change(thing, (board) => [{ ...board, coordinator: session, model }, null], null, ctx),
			remaking: ({ thing }, ctx) => change(thing, (board) => [{ ...board, takeover: "making" }, null], null, ctx),
			takenOver: ({ thing, session }, ctx) => change(thing, (board) => [takenOver(board, session), null], null, ctx),
			setLimit: ({ thing, limit }, ctx) => change(thing, (board) => [{ ...board, limit }, null], null, ctx),
			addWorker: ({ thing, worker: added }, ctx) =>
				change(
					thing,
					(board) => [moved({ ...board, workers: [...board.workers, added] }, added.goal, added.startedAt), null],
					null,
					ctx,
				),
			queue: ({ thing, session, message, now }, ctx) =>
				change(
					thing,
					(board) => [
						worker(moved(board, goalOf(board, session), now), session, (each) =>
							// A deleted worker reads nothing any more. An archived one is given it once a person restores it,
							// and is not at work until then.
							each.outgoing.some(({ id }) => id === message.id) || each.away === "deleted"
								? each
								: {
										...each,
										awaiting: each.away === null,
										startedAt: each.awaiting || each.away !== null ? each.startedAt : now,
										outgoing: [...each.outgoing, message],
									},
						),
						null,
					],
					null,
					ctx,
				),
			atWork: ({ thing, session, now }, ctx) =>
				change(
					thing,
					(board) => {
						const idle = board.workers.some(
							(each) => each.session === session && !each.awaiting && each.away === null,
						);
						if (!idle) return [board, null];
						return [
							worker(moved(board, goalOf(board, session), now), session, (each) => ({
								...each,
								awaiting: true,
								startedAt: now,
							})),
							null,
						];
					},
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
			takeNews: ({ thing, session, facts, answers, reason, now }, ctx) =>
				change(thing, (board) => [withNews(board, session, facts, answers, now, reason), null], null, ctx),
			away: ({ thing, session, away, now }, ctx) =>
				change(thing, (board) => [withAway(board, session, away, now), null], null, ctx),
			back: ({ thing, session, now }, ctx) =>
				change(thing, (board) => [withBack(board, session, now), null], null, ctx),
			batch: ({ thing, id, now, pace }, ctx) =>
				change<Batch | null>(
					thing,
					(board) => {
						if (board.batch !== null) return [board, board.batch];
						const next = batched(board, id, now, pace);
						return [next, next.batch];
					},
					null,
					ctx,
				),
			saveGoal: ({ thing, goal, now }, ctx) =>
				change(thing, (board) => [withGoal(board, goal, now), null], null, ctx),
			setAim: ({ thing, aim }, ctx) => change(thing, (board) => [{ ...board, aim }, null], null, ctx),
			note: ({ thing, session, text }, ctx) =>
				change(thing, (board) => [worker(board, session, (each) => ({ ...each, note: text })), null], null, ctx),
			offer: ({ thing, offers }, ctx) =>
				change(
					thing,
					(board) => [
						{
							...board,
							// The last ones stay with what became of them, for their cards in the chat.
							offers: [
								...board.offers.map((each) =>
									each.state === "offered" ? { ...each, state: "replaced" as const } : each,
								),
								...offers,
							].slice(-24),
						},
						null,
					],
					null,
					ctx,
				),
			choose: ({ thing, ids, state }, ctx) =>
				change<Offer[]>(
					thing,
					(board) => {
						const open = board.offers.filter((each) => each.state === "offered" && ids.includes(each.id));
						return [
							{
								...board,
								offers: board.offers.map((each) => (open.includes(each) ? { ...each, state } : each)),
							},
							open,
						];
					},
					[],
					ctx,
				),
			batchSent: ({ thing, id }, ctx) =>
				change(thing, (board) => [board.batch?.id === id ? { ...board, batch: null } : board, null], null, ctx),
		};
	});
}

const goalOf = (board: Plan, session: SessionId) =>
	board.workers.find((each) => each.session === session)?.goal ?? null;

/** `board` with goal `args.id` made, or the fields given changed. */
function withGoal(board: Plan, { id, ...given }: Static<typeof GoalArgs>, now: number): Plan {
	const before = board.goals.find((goal) => goal.id === id);
	const start: Goal = before ?? {
		id,
		title: id,
		done: "",
		state: "active",
		next: "",
		ask: "",
		request: "",
		result: "",
		createdAt: now,
		updatedAt: now,
		nudged: false,
	};
	const fields = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));
	const next: Goal = { ...start, ...fields, updatedAt: now };
	// Back from the person, or open again: it may be reminded of again.
	if (next.state === "active" && start.state !== "active") next.nudged = false;
	if (next.state !== "waiting") {
		next.ask = "";
		next.request = "";
	}
	return {
		...board,
		goals: before ? board.goals.map((goal) => (goal === before ? next : goal)) : [...board.goals, next],
	};
}
