import assert from "node:assert/strict";
import { it } from "node:test";
import { ownWords, workerBrief } from "../brief.ts";
import { EMPTY, type Goal, type Plan, type Session, type Worker } from "../contract.ts";
import {
	batched,
	boardOf,
	checkDue,
	due,
	type Facts,
	newsOf,
	planOf,
	secondFrom,
	stalled,
	stateText,
	withNews,
} from "../rules.ts";

const PACE = { gather: 5, gap: 60, stall: 100, check: 100_000 };
const IDLE: Facts = { run: "idle", busy: 0, answeredAt: 0, touchedAt: 1 };
const worker = (name: string, more: Partial<Worker> = {}): Worker => ({
	session: name as Session,
	name,
	call: name,
	goal: null,
	note: "",
	startedAt: 0,
	awaiting: true,
	last: null,
	news: [],
	more: 0,
	stopping: false,
	seen: { answered: 0, ended: 0 },
	outgoing: [],
	...more,
});
const board = (...workers: Worker[]): Plan => ({ ...EMPTY, coordinator: "c" as Session, workers });
const goal = (id: string, more: Partial<Goal> = {}): Goal => ({
	id,
	title: id,
	done: "it works",
	state: "active",
	next: "split it",
	ask: "",
	request: "",
	result: "",
	createdAt: 0,
	updatedAt: 0,
	nudged: false,
	...more,
});
/** A coordinator at rest since long ago. */
const REST = { run: "idle", touchedAt: 0 } as const;

it("takes an answer in once, and only when nothing works any more", () => {
	const seen = { answered: 0, ended: 0 };
	assert.equal(newsOf(seen, IDLE), undefined);
	assert.equal(newsOf(seen, { ...IDLE, busy: 1, answeredAt: 9 }), undefined, "a subagent still works");
	assert.deepEqual(newsOf(seen, { ...IDLE, answeredAt: 9 }), { kind: "finished", at: 9 });
	const once = withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, "Done", 100);
	assert.equal(once.workers[0]?.awaiting, false);
	assert.equal(withNews(once, "a", { ...IDLE, answeredAt: 9 }, "Done", 200), once, "the same answer again is no news");
	assert.notEqual(withNews(once, "a", { ...IDLE, answeredAt: 10 }, "More", 200), once);
});

it("keeps the coordinator's own stop quiet, and tells a person's", () => {
	const stop: Facts = { ...IDLE, run: "stopped", touchedAt: 5 };
	const own = withNews(board(worker("a", { stopping: true })), "a", stop, "", 100);
	assert.deepEqual([own.newsAt, own.workers[0]?.news, own.workers[0]?.awaiting], [null, [], false]);
	assert.equal(withNews(board(worker("a")), "a", stop, "", 100).workers[0]?.news.length, 1);
});

it("waits for the turn, the gathering and the gap; a failure breaks the gap", () => {
	const done = { ...withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, "Done", 100), batchedAt: 90 };
	assert.equal(due(done, REST, 104, PACE), false, "gathers");
	assert.equal(due(done, REST, 110, PACE), false, "keeps the gap");
	assert.equal(due(done, REST, 150, PACE), true);
	assert.equal(due(done, { ...REST, run: "busy" }, 150, PACE), false);
	assert.equal(due(done, { ...REST, run: "stopped" }, 150, PACE), false);
	const failed = {
		...withNews(board(worker("a")), "a", { ...IDLE, run: "failed", touchedAt: 9 }, "x", 100),
		batchedAt: 90,
	};
	assert.equal(due(failed, REST, 110, PACE), true);
});

it("is one bounded message however many workers there are, failures first", () => {
	const many = Array.from({ length: 50 }, (_, n) => {
		const last = { kind: n === 49 ? "failed" : "finished", at: n, said: 'He said "hi"\n'.repeat(500) } as const;
		return worker(`w${n}`, { awaiting: false, last, news: [last] });
	});
	const next = batched({ ...board(...many), newsAt: 1 }, "b", 100);
	const text = next.batch?.text ?? "";
	assert.ok(text.length < 5_000, String(text.length));
	assert.match(text, /^- failed · "w49"/m);
	assert.match(text, /and 42 more/);
	assert.equal(text.split("\n").length, 11, "a worker's line breaks stay in its line");
	assert.deepEqual([next.batch?.wake.items.length, next.batch?.wake.more], [8, 42]);
	assert.ok(next.workers.every(({ news }) => news.length === 0));
});

it("tells all a worker came to since the last batch in one line, each with its share of it", () => {
	const answer = (plan: Plan, at: number, said: string) => withNews(plan, "a", { ...IDLE, answeredAt: at }, said, 100);
	const twice = answer(answer(board(worker("a")), 9, "First."), 10, "Second.");
	assert.deepEqual(
		twice.workers[0]?.news.map(({ said }) => said),
		["First.", "Second."],
	);
	const told = batched(twice, "b", 200, PACE);
	assert.match(
		told.batch?.text ?? "",
		/^- finished · "a" \(a\): 2 since you last heard, oldest first: finished "First\.", then finished "Second\."$/m,
	);
	assert.deepEqual(
		told.batch?.wake.items.map(({ kind, said }) => [kind, said]),
		[["finished", "First. → Second."]],
	);
	assert.deepEqual([told.workers[0]?.news, told.workers[0]?.more], [[], 0]);

	const failed = withNews(
		answer(board(worker("a")), 9, "A long answer. ".repeat(100)),
		"a",
		{ ...IDLE, run: "failed", answeredAt: 9, touchedAt: 20 },
		"The model refused.",
		100,
	);
	const [line] = (batched(failed, "b", 200, PACE).batch?.text ?? "").split("\n").slice(1);
	assert.match(line ?? "", /^- failed · .*finished "A long answer\. .*…", then failed "The model refused\."$/);
	assert.ok((line ?? "").length < 450, "the short one whole, the long one the rest of the room");

	const often = [1, 2, 3, 4, 5].reduce((plan, n) => answer(plan, n, `Answer ${n}.`), board(worker("a")));
	assert.deepEqual([often.workers[0]?.news.length, often.workers[0]?.more], [3, 2], "the board stays small");
	assert.match(
		batched(often, "b", 200, PACE).batch?.text ?? "",
		/5 since you last heard, oldest first: 2 earlier, then finished "Answer 3\."/,
	);
});

it("says a worker's goal and the saved next step with its news", () => {
	const plan = { ...board(worker("a", { goal: "themes" })), goals: [goal("themes")] };
	const next = batched(withNews(plan, "a", { ...IDLE, answeredAt: 9 }, "Slice works", 100), "b", 200, PACE);
	assert.match(next.batch?.text ?? "", /goal themes, done means "it works", your next step was "split it"/);
});

it("reminds once of a goal nothing moves on, and again only after something moved", () => {
	const plan = { ...board(), goals: [goal("themes"), goal("asked", { state: "waiting" })] };
	assert.equal(due(plan, REST, 99, PACE), false, "not yet");
	assert.equal(due(plan, { ...REST, touchedAt: 50 }, 120, PACE), false, "the coordinator just spoke");
	assert.equal(due(plan, REST, 120, PACE), true);
	const reminded = batched(plan, "b", 120, PACE);
	assert.match(reminded.batch?.text ?? "", /Nothing moves on this goal/);
	assert.deepEqual(
		reminded.batch?.wake.stalled.map(({ id }) => id),
		["themes"],
	);
	assert.equal(due({ ...reminded, batch: null }, REST, 10_000, PACE), false, "once");

	const busy = { ...plan, workers: [worker("a", { goal: "themes" })] };
	assert.deepEqual(stalled(busy, 1_000, PACE), []);
	assert.deepEqual(stalled({ ...plan, workers: [worker("a")] }, 1_000, PACE), [], "one on no goal may be on it");
	const after = withNews(
		{ ...busy, goals: [goal("themes", { nudged: true })] },
		"a",
		{ ...IDLE, answeredAt: 9 },
		"x",
		500,
	);
	assert.equal(after.goals[0]?.nudged, false, "its news makes it count anew");
});

it("checks after 1, 2, 4, 8 and 16 of its times, then daily, once each", () => {
	const pace = { ...PACE, check: 10 };
	/** When it is told over 80 times, looked at each moment, of something last heard of at 5. */
	const told: number[] = [];
	for (let now = 5; now <= 5 + 800; now++) if (checkDue(5, told.at(-1) ?? 0, now, pace)) told.push(now);
	assert.deepEqual(
		told.map((at) => (at - 5) / 10),
		[1, 2, 4, 8, 16, 24, 48, 72],
	);
	assert.equal(checkDue(5, 0, 5 + 500, pace), true, "one missed while the computer slept comes late, not never");
});

it("has the coordinator check on work gone quiet: a goal's, a worker's on none, and a goal it left lying", () => {
	const pace = { ...PACE, check: 1_000 };
	const hung = {
		...board(worker("a", { goal: "themes", note: "Mapping" }), worker("b", { startedAt: 100 })),
		goals: [goal("themes"), goal("asked", { state: "waiting" })],
	};
	assert.equal(due(hung, REST, 999, pace), false, "not yet");
	assert.equal(due(hung, { ...REST, run: "stopped" }, 5_000, pace), false, "stopped by a person");
	assert.equal(due(hung, REST, 1_100, pace), true);
	const woken = batched(hung, "b", 1_100, pace);
	const text = woken.batch?.text ?? "";
	assert.match(text, /Check on work that has gone quiet/);
	assert.match(text, /- themes .*"a" \(a\) is at work, last said it does "Mapping"/);
	assert.match(text, /- b · "b" · nothing heard/);
	assert.doesNotMatch(text, /asked|Nothing moves/);
	assert.equal(due({ ...woken, batch: null }, REST, 1_900, pace), false, "once");
	assert.equal(due({ ...woken, batch: null }, REST, 2_000, pace), true, "again when it stays quiet");

	const left = { ...board(), goals: [goal("themes", { nudged: true })] };
	assert.equal(due(left, REST, 1_000, pace), true, "reminded before, and nothing came of it");
	assert.match(batched(left, "b", 1_000, pace).batch?.text ?? "", /Nothing moves on this goal/);
});

it("shows the coordinator what each idle worker knows, and no passing notes", () => {
	const plan = {
		...board(
			worker("Researcher", {
				awaiting: false,
				last: { kind: "finished", at: 1, said: "Tokens can be overridden." },
			}),
			worker("Builder", { goal: "themes", note: "Mapping palettes" }),
		),
		goals: [goal("themes")],
	};
	const text = stateText(plan);
	assert.match(text, /themes · "themes" · done means "it works" · next: "split it"/);
	assert.match(text, /Working \(1 of 4\):\n- "Builder" \(Builder\) · goal themes/);
	assert.match(text, /"Researcher" \(Researcher\) · finished · reported "Tokens can be overridden\."/);
	assert.doesNotMatch(text, /Mapping palettes/);
});

it("takes a board of the first version over, and shows it to its holders", () => {
	const old = boardOf(board(worker("a", { awaiting: false, last: { kind: "finished", at: 7, said: "Done" } })));
	const plan = planOf({ ...old, batch: { id: "b", text: "news" } });
	assert.deepEqual(plan.goals, []);
	assert.equal(plan.workers[0]?.last?.said, "Done");
	assert.equal(plan.batch?.id, "b");
	assert.deepEqual(boardOf(plan), { ...old, batch: { id: "b", text: "news" } });

	const working = planOf(boardOf(board(worker("a"))), 5_000);
	assert.equal(due(working, REST, 5_200, { ...PACE, check: 1_000 }), false, "not quiet since forever");
	assert.equal(due(working, REST, 6_000, { ...PACE, check: 1_000 }), true);
});

it("takes a plan of the second version over: what was not heard yet is a worker's news, and shows it to its holders", () => {
	const last = { kind: "finished", at: 7, said: "Done" } as const;
	const unheard = worker("a", { awaiting: false, last, news: [last] });
	const second = secondFrom({ ...board(unheard, worker("b", { awaiting: false, last })), goals: [goal("themes")] });
	assert.deepEqual(
		second.workers.map((each) => each.unheard),
		[true, false],
	);
	const plan = planOf(second);
	assert.deepEqual(
		plan.workers.map(({ news, more }) => [news, more]),
		[
			[[last], 0],
			[[], 0],
		],
	);
	assert.deepEqual(plan.goals, [goal("themes")]);
	assert.deepEqual(secondFrom(plan), second);
	assert.match(batched({ ...plan, newsAt: 1 }, "b", 200, PACE).batch?.text ?? "", /- finished · "a" \(a\): "Done"/);
});

it("shows a person the coordinator's words of a brief, not what every worker is told", () => {
	const text = workerBrief("Mapper", "Map the palettes.\n\nOne file each.", "Themes for Pi", goal("themes"));
	assert.match(text, /You are the worker "Mapper"/);
	assert.equal(ownWords(text), "Map the palettes.\n\nOne file each.");
	assert.equal(ownWords("A message of its own"), "A message of its own");
});
