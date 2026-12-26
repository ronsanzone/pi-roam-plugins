// What the page shows of a plan, pure: which goals and workers need the person, move, or are done.
import type { RequestId, RequestView } from "@earendil-works/pi-roam/v1";
import type { Goal, Offer, Plan, Worker } from "./contract.ts";

export type GoalBlock = { readonly goal: Goal; readonly workers: readonly Worker[] };
/** An open question a worker asked the person itself, which the reader may answer. */
export type Ask = {
	readonly request: RequestId;
	/** The worker's session. */
	readonly session: string;
	readonly raisedAt: number;
	/** The question's words, shown until its form is read. */
	readonly description: string;
};
/** A worker that waits for the person's answer: its goal, and its questions, the oldest first. */
export type Asking = { readonly worker: Worker; readonly goal: Goal | undefined; readonly asks: readonly Ask[] };
export type Overview = {
	readonly needs: {
		readonly goals: readonly GoalBlock[];
		readonly workers: readonly Worker[];
		readonly asking: readonly Asking[];
	};
	readonly progress: { readonly goals: readonly GoalBlock[]; readonly workers: readonly Worker[] };
	readonly done: { readonly goals: readonly GoalBlock[]; readonly workers: readonly Worker[] };
	readonly offers: readonly Offer[];
	/** The facts of the status line. */
	readonly needsYou: number;
	readonly failed: number;
	readonly working: number;
};

/** When a worker last came to something. */
const lately = (worker: Worker) => Math.max(worker.startedAt, worker.last?.at ?? 0);
/** Whether a worker is at work: never one whose session a person archived or deleted. */
export const atWork = (worker: Worker) => worker.awaiting && worker.away === null;
/** Whether a worker's session is there: one archived or deleted has nothing to open, and nothing of it needs anyone. */
const here = (worker: Worker) => worker.away === null;
/** At work first, then the newest; those whose session is archived or deleted last. */
const byWork = (a: Worker, b: Worker) =>
	Number(atWork(b)) - Number(atWork(a)) || Number(here(b)) - Number(here(a)) || lately(b) - lately(a);

/**
 * The questions among `inbox` (the reader's open requests they may answer) that a worker of `plan` asked, the oldest
 * first. Not the coordinator's own, which stand with their goals, nor those of a worker whose session is archived or
 * deleted, which has no session to take the answer.
 */
export function asksOf(
	plan: Plan,
	inbox: readonly Pick<RequestView, "request" | "raisedAt" | "description" | "conversation">[],
): Ask[] {
	const asking = new Set<string>(plan.workers.filter(here).map(({ session }) => session));
	return inbox
		.flatMap(({ request, raisedAt, description, conversation }) =>
			conversation !== undefined && asking.has(conversation.session)
				? [{ request, session: conversation.session as string, raisedAt, description }]
				: [],
		)
		.sort((a, b) => a.raisedAt - b.raisedAt);
}

/** What the page shows of `plan`; `asks`: the open questions its workers asked the reader (`asksOf`). */
export function overviewOf({ goals, workers, offers }: Plan, asks: readonly Ask[] = []): Overview {
	// A worker that asked stands under what needs the person, with its questions, and nowhere else by itself.
	const asking: Asking[] = [...new Set(asks.map(({ session }) => session))].flatMap((session) => {
		const worker = workers.find((each) => each.session === session && here(each));
		const goal = goals.find(({ id }) => id === worker?.goal);
		return worker === undefined ? [] : [{ worker, goal, asks: asks.filter((each) => each.session === session) }];
	});
	const asked = new Set(asking.map(({ worker }) => worker));
	const known = new Set(goals.map(({ id }) => id));
	const blocks = goals.map((goal) => ({
		goal,
		workers: workers.filter((each) => each.goal === goal.id).sort(byWork),
	}));
	const alone = workers
		.filter((worker) => !asked.has(worker) && (worker.goal === null || !known.has(worker.goal)))
		.sort(byWork);
	/** Its newest work failed, and nothing was started after it. A worker that is away is nobody's to look at. */
	const broken = ({ workers: own }: GoalBlock) => !own.some(atWork) && own.find(here)?.last?.kind === "failed";
	const newest = Math.max(0, ...workers.map(({ startedAt }) => startedAt));
	const failed = alone.filter(
		(worker) => here(worker) && !worker.awaiting && worker.last?.kind === "failed" && worker.last.at > newest,
	);
	const open = blocks.filter(({ goal }) => goal.state === "active");
	const waiting = blocks.filter(({ goal }) => goal.state === "waiting");
	const stuck = open.filter(broken);
	return {
		needs: { goals: [...waiting, ...stuck], workers: failed, asking },
		progress: { goals: open.filter((block) => !broken(block)), workers: alone.filter(atWork) },
		done: {
			goals: blocks
				.filter(({ goal }) => goal.state === "done" || goal.state === "dropped")
				.sort((a, b) => b.goal.updatedAt - a.goal.updatedAt),
			workers: alone.filter((worker) => !atWork(worker) && !failed.includes(worker)),
		},
		offers: offers.filter(({ state }) => state === "offered"),
		needsYou: waiting.length + asking.length,
		failed: stuck.length + failed.length,
		working: workers.filter(atWork).length,
	};
}
