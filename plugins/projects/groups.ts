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
/** At work first, then the newest. */
const byWork = (a: Worker, b: Worker) => Number(b.awaiting) - Number(a.awaiting) || lately(b) - lately(a);

export function overviewOf({ goals, workers, offers }: Plan): Overview {
	const known = new Set(goals.map(({ id }) => id));
	const blocks = goals.map((goal) => ({
		goal,
		workers: workers.filter((each) => each.goal === goal.id).sort(byWork),
	}));
	const alone = workers.filter(({ goal }) => goal === null || !known.has(goal)).sort(byWork);
	/** Its newest work failed, and nothing was started after it. */
	const broken = ({ workers: own }: GoalBlock) =>
		!own.some(({ awaiting }) => awaiting) && own[0]?.last?.kind === "failed";
	const newest = Math.max(0, ...workers.map(({ startedAt }) => startedAt));
	const failed = alone.filter(({ awaiting, last }) => !awaiting && last?.kind === "failed" && last.at > newest);
	const open = blocks.filter(({ goal }) => goal.state === "active");
	const waiting = blocks.filter(({ goal }) => goal.state === "waiting");
	const stuck = open.filter(broken);
	return {
		needs: { goals: [...waiting, ...stuck], workers: failed },
		progress: { goals: open.filter((block) => !broken(block)), workers: alone.filter(({ awaiting }) => awaiting) },
		done: {
			goals: blocks
				.filter(({ goal }) => goal.state === "done" || goal.state === "dropped")
				.sort((a, b) => b.goal.updatedAt - a.goal.updatedAt),
			workers: alone.filter((worker) => !worker.awaiting && !failed.includes(worker)),
		},
		offers: offers.filter(({ state }) => state === "offered"),
		needsYou: waiting.length,
		failed: stuck.length + failed.length,
		working: workers.filter(({ awaiting }) => awaiting).length,
	};
}
