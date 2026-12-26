import assert from "node:assert/strict";
import { it } from "node:test";
import { EMPTY, type Goal, type Plan, type Session, type Worker } from "../contract.ts";
import { overviewOf } from "../groups.ts";

const worker = (name: string, more: Partial<Worker> = {}): Worker => ({
	session: name as Session,
	name,
	call: name,
	goal: null,
	note: "",
	startedAt: 1,
	awaiting: false,
	last: { kind: "finished", at: 5, said: "" },
	news: [],
	more: 0,
	away: null,
	stopping: false,
	seen: { answered: 0, ended: 0 },
	outgoing: [],
	...more,
});
const failed = { last: { kind: "failed", at: 9, said: "x" } } as const;
const goal = (id: string, state: Goal["state"]): Goal => ({
	id,
	title: id,
	done: "",
	state,
	next: "",
	ask: "",
	request: "",
	result: "",
	createdAt: 0,
	updatedAt: 0,
	nudged: false,
});
const shape = (plan: Partial<Plan>) => {
	const { needs, progress, done, needsYou, failed: broken, working } = overviewOf({ ...EMPTY, ...plan });
	const names = (list: typeof needs) => [
		...list.goals.map((block) => block.goal.id),
		...list.workers.map(({ name }) => name),
	];
	return { needs: names(needs), progress: names(progress), done: names(done), facts: [needsYou, broken, working] };
};

it("is a list of workers without goals", () => {
	assert.deepEqual(shape({ workers: [worker("a", { awaiting: true }), worker("b"), worker("c", failed)] }), {
		needs: ["c"],
		progress: ["a"],
		done: ["b"],
		facts: [0, 1, 1],
	});
});

it("puts questions and failures nothing followed first", () => {
	const plan = {
		goals: [goal("asks", "waiting"), goal("broken", "active"), goal("retried", "active"), goal("over", "done")],
		workers: [
			worker("x", { goal: "broken", ...failed }),
			worker("y", { goal: "retried", ...failed }),
			worker("z", { goal: "retried", awaiting: true, startedAt: 10 }),
		],
	};
	assert.deepEqual(shape(plan), {
		needs: ["asks", "broken"],
		progress: ["retried"],
		done: ["over"],
		facts: [1, 1, 1],
	});
});

it("lets a failure of no goal go once other work was started after it", () => {
	assert.deepEqual(shape({ workers: [worker("c", failed), worker("d", { startedAt: 10 })] }).needs, []);
});
