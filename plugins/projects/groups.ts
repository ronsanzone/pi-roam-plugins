// What the page shows of a plan, pure: which goals and workers need the person, move, or are done.
import type { Goal, Offer, Plan, Worker } from "./contract.ts";

export type GoalBlock = { readonly goal: Goal; readonly workers: readonly Worker[] };
export type Overview = {
	readonly needs: { readonly goals: readonly GoalBlock[]; readonly workers: readonly Worker[] };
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

export function overviewOf({ goals, workers, offers }: Plan): Overview {
	const known = new Set(goals.map(({ id }) => id));
	const blocks = goals.map((goal) => ({
		goal,
		workers: workers.filter((each) => each.goal === goal.id).sort(byWork),
	}));
	const alone = workers.filter(({ goal }) => goal === null || !known.has(goal)).sort(byWork);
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
		needs: { goals: [...waiting, ...stuck], workers: failed },
		progress: { goals: open.filter((block) => !broken(block)), workers: alone.filter(atWork) },
		done: {
			goals: blocks
				.filter(({ goal }) => goal.state === "done" || goal.state === "dropped")
				.sort((a, b) => b.goal.updatedAt - a.goal.updatedAt),
			workers: alone.filter((worker) => !atWork(worker) && !failed.includes(worker)),
		},
		offers: offers.filter(({ state }) => state === "offered"),
		needsYou: waiting.length,
		failed: stuck.length + failed.length,
		working: workers.filter(atWork).length,
	};
}
