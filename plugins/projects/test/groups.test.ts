import assert from "node:assert/strict";
import { it } from "node:test";
import { EMPTY, type Goal, type Plan, type Session, type Worker } from "../contract.ts";
import { type Ask, asksOf, overviewOf } from "../groups.ts";

const worker = (name: string, more: Partial<Worker> = {}): Worker => ({
	session: name as Session,
	name,
	call: name,
	goal: null,
	note: "",
	startedAt: 1,
	awaiting: false,
	handed: false,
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
const shape = (plan: Partial<Plan>, asks: readonly Ask[] = []) => {
	const { needs, progress, done, needsYou, failed: broken, working } = overviewOf({ ...EMPTY, ...plan }, asks);
	const names = (list: typeof progress) => [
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

it("sets a worker whose session is archived or deleted with the done ones, whatever it last came to", () => {
	const away = [
		worker("binned", { ...failed, away: "deleted" }),
		// As a plan might have it for a moment: away counts, whatever else it says.
		worker("shelved", { awaiting: true, startedAt: 20, away: "archived" }),
	];
	assert.deepEqual(shape({ workers: away }), {
		needs: [],
		progress: [],
		done: ["shelved", "binned"],
		facts: [0, 0, 0],
	});

	const plan = {
		goals: [goal("themes", "active")],
		workers: [
			worker("gone", { goal: "themes", ...failed, startedAt: 30, away: "deleted" }),
			worker("done", { goal: "themes", startedAt: 10 }),
			worker("at it", { goal: "themes", awaiting: true, startedAt: 5 }),
		],
	};
	assert.deepEqual(shape(plan), { needs: [], progress: ["themes"], done: [], facts: [0, 0, 1] });
	assert.deepEqual(
		overviewOf({ ...EMPTY, ...plan }).progress.goals[0]?.workers.map(({ name }) => name),
		["at it", "done", "gone"],
		"after those at work and those that came back",
	);
	const left = { ...plan, workers: plan.workers.slice(0, 2) };
	assert.deepEqual(shape(left).needs, [], "its failure is no longer the goal's: the goal is not stuck on it");
});

it("sets a worker that asked the person a question under what needs them, once, with its questions", () => {
	const ask = (session: string, request: string, raisedAt: number): Ask => ({
		request: request as Ask["request"],
		session,
		raisedAt,
		description: `${request}?`,
	});
	const plan = {
		...EMPTY,
		goals: [goal("themes", "active")],
		workers: [
			worker("mapper", { goal: "themes", awaiting: true }),
			worker("alone"),
			worker("busy", { awaiting: true }),
			worker("quiet"),
			worker("shelved", { away: "archived" }),
		],
	};
	// As the reader's Inbox has them: the coordinator's own, another session's, an archived worker's, and the workers'.
	const inbox = [
		{ request: "own", raisedAt: 1, description: "own?", conversation: { session: "lead" } },
		{ request: "late", raisedAt: 9, description: "late?", conversation: { session: "mapper" } },
		{ request: "else", raisedAt: 2, description: "else?", conversation: { session: "elsewhere" } },
		{ request: "none", raisedAt: 2, description: "none?" },
		{ request: "gone", raisedAt: 2, description: "gone?", conversation: { session: "shelved" } },
		{ request: "first", raisedAt: 3, description: "first?", conversation: { session: "alone" } },
		{ request: "early", raisedAt: 4, description: "early?", conversation: { session: "mapper" } },
		{ request: "third", raisedAt: 5, description: "third?", conversation: { session: "busy" } },
	] as unknown as Parameters<typeof asksOf>[1];
	const asks = asksOf({ ...plan, coordinator: "lead" as Session }, inbox);
	assert.deepEqual(asks, [
		ask("alone", "first", 3),
		ask("mapper", "early", 4),
		ask("busy", "third", 5),
		ask("mapper", "late", 9),
	]);

	const { needs, progress, done, needsYou, working } = overviewOf(plan, asks);
	assert.deepEqual(
		needs.asking.map(({ worker: { name }, goal: of, asks: own }) => [
			name,
			of?.id,
			own.map(({ request }) => request),
		]),
		[
			["alone", undefined, ["first"]],
			["mapper", "themes", ["early", "late"]],
			["busy", undefined, ["third"]],
		],
		"by their oldest question",
	);
	assert.deepEqual([needsYou, working], [3, 2], "each counts once, and one at work still works");
	assert.deepEqual(
		[progress.workers, done.workers].map((rows) => rows.map(({ name }) => name)),
		[[], ["quiet", "shelved"]],
		"not a second time as a row of its own",
	);
	assert.deepEqual(
		progress.goals[0]?.workers.map(({ name }) => name),
		["mapper"],
		"a plain row in its goal still",
	);
	assert.deepEqual(shape(plan).facts, [0, 0, 2], "answered or withdrawn, it is a worker as before");
	assert.deepEqual(shape(plan).done, ["alone", "quiet", "shelved"]);
});
