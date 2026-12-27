import assert from "node:assert/strict";
import { it } from "node:test";
import { ownWords, workerBrief } from "../brief.ts";
import { EMPTY, type Goal, type Plan, type Session, type Worker } from "../contract.ts";
import { overviewOf } from "../groups.ts";
import {
	awayRefusal,
	batched,
	boardOf,
	checkDue,
	due,
	type Facts,
	isBusy,
	newsOf,
	planOf,
	secondFrom,
	stalled,
	stateText,
	takenOver,
	unanswered,
	withAway,
	withBack,
	withMessage,
	withNews,
	withRest,
	withSeenAtWork,
	working,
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
	handed: true,
	last: null,
	news: [],
	more: 0,
	away: null,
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
	assert.deepEqual(newsOf(seen, { ...IDLE, answeredAt: 9 }), { answered: true, working: false });
	const once = withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, [{ at: 9, said: "Done" }], 100);
	assert.equal(once.workers[0]?.awaiting, false);
	assert.equal(
		withNews(once, "a", { ...IDLE, answeredAt: 9 }, [{ at: 9, said: "Done" }], 200),
		once,
		"the same answer again is no news",
	);
	assert.notEqual(withNews(once, "a", { ...IDLE, answeredAt: 10 }, [{ at: 10, said: "More" }], 200), once);
});

it("takes in every answer a worker gave since the last, in order, the first while it works on what came next", () => {
	const seen = { answered: 5, ended: 0 };
	const AT_WORK: Facts = { ...IDLE, run: "busy", busy: 1 };
	assert.deepEqual(newsOf(seen, { ...AT_WORK, answeredAt: 9 }), { answered: true, working: true });
	assert.equal(newsOf(seen, { ...AT_WORK, answeredAt: 5 }), undefined, "at work, and nothing new");
	const answers = [
		{ at: 4, said: "Heard before." },
		{ at: 8, said: "First." },
		{ at: 9, said: "Second." },
	];
	const said = (plan: Plan) => plan.workers[0]?.news.map((each) => each.said);

	const both = withNews(board(worker("a", { seen })), "a", { ...IDLE, answeredAt: 9 }, answers, 100);
	assert.deepEqual(said(both), ["First.", "Second."], "both, though a look saw it only after the second");
	assert.deepEqual(
		[both.workers[0]?.last?.said, both.workers[0]?.awaiting, both.workers[0]?.seen.answered],
		["Second.", false, 9],
	);
	assert.equal(withNews(both, "a", { ...IDLE, answeredAt: 9 }, answers, 200), both, "once");

	const on = withNews(
		board(worker("a", { seen, note: "Mapping" })),
		"a",
		{ ...AT_WORK, answeredAt: 8 },
		answers.slice(0, 2),
		100,
	);
	assert.deepEqual(said(on), ["First."]);
	assert.deepEqual([on.workers[0]?.awaiting, on.workers[0]?.note, on.newsAt], [true, "Mapping", 100], "still at work");
	assert.match(
		batched(on, "b", 200, PACE).batch?.text ?? "",
		/^- finished · "a" \(a\): "First\." · at work again, on what it got since: more news will come$/m,
	);
	const rests = withNews(on, "a", { ...IDLE, answeredAt: 9 }, answers, 200);
	assert.deepEqual([said(rests), rests.workers[0]?.awaiting], [["First.", "Second."], false]);

	// It answered, and the answer is not among what its session lets be read (too far back, thinking only, cut off):
	// told all the same, and never sent to report for it, which would hand back an older answer as if it were this one.
	const UNREAD =
		/^- finished · "a" \(a\): it answered, but not in words that can be read from here: report may show an older answer, so ask it with tell to say it again(?: · at work again, .*)?$/m;
	const unread = withNews(board(worker("a", { seen })), "a", { ...AT_WORK, answeredAt: 9 }, [], 100);
	assert.deepEqual(
		[unread.newsAt, said(unread), unread.workers[0]?.seen.answered, unread.workers[0]?.awaiting],
		[100, [""], 9, true],
		"at work again: still at work, and not asked again",
	);
	assert.match(batched(unread, "b", 200, PACE).batch?.text ?? "", UNREAD);
	assert.equal(
		batched(unread, "b", 200, PACE).batch?.wake.items[0]?.said,
		"It answered, but not in words that can be read.",
	);
	assert.equal(withNews(unread, "a", { ...AT_WORK, answeredAt: 9 }, [], 200), unread);
	const wordless = withNews(board(worker("a", { seen })), "a", { ...IDLE, answeredAt: 9 }, [], 100);
	assert.deepEqual([said(wordless), wordless.workers[0]?.awaiting], [[""], false], "at rest: heard of all the same");
	assert.match(batched(wordless, "b", 200, PACE).batch?.text ?? "", UNREAD);
	const mixed = withNews(wordless, "a", { ...IDLE, answeredAt: 10 }, [{ at: 10, said: "Later." }], 150);
	assert.match(
		batched(mixed, "b", 200, PACE).batch?.text ?? "",
		/2 since you last heard, oldest first: finished, but not in words that can be read from here \(report may show an older answer: ask it with tell to say it again\), then finished "Later\."$/m,
	);

	const broke = withNews(
		board(worker("a", { seen })),
		"a",
		{ ...IDLE, run: "failed", answeredAt: 8, touchedAt: 12 },
		answers.slice(0, 2),
		100,
		"The model refused.",
	);
	assert.deepEqual(
		broke.workers[0]?.news.map((each) => [each.kind, each.said]),
		[
			["finished", "First."],
			["failed", "The model refused."],
		],
	);
	assert.equal(broke.workers[0]?.last?.kind, "failed");

	// Report can't read it either: it is left out of how many answers report is asked for.
	const cut = withNews(
		withNews(
			wordless,
			"a",
			{ ...IDLE, answeredAt: 10 },
			[{ at: 10, said: `Long. ${"On and on. ".repeat(60)}` }],
			150,
		),
		"a",
		{ ...IDLE, answeredAt: 11 },
		[{ at: 11, said: `Longer. ${"On and on. ".repeat(60)}` }],
		160,
	);
	assert.match(
		batched(cut, "b", 200, PACE).batch?.text ?? "",
		/3 since you last heard, .* · not all of it is here: report with last 2 reads its 2 newest answers whole$/m,
	);

	const long = withNews(
		board(worker("a")),
		"a",
		{ ...IDLE, answeredAt: 9 },
		[8, 9].map((at) => ({ at, said: `Answer ${at}. ${"It goes on. ".repeat(100)}` })),
		100,
	);
	assert.match(
		batched(long, "b", 200, PACE).batch?.text ?? "",
		/finished "Answer 8\. .*…", then finished "Answer 9\. .*…" · not all of it is here: report with last 2 reads its 2 newest answers whole$/m,
	);
});

it("counts every worker at work against the limit once, whoever started its run", () => {
	const plan = board(
		worker("handed"),
		worker("asked", { awaiting: false }),
		worker("idle", { awaiting: false }),
		worker("archived", { awaiting: false, away: "archived" }),
	);
	const facts = new Map<string, Facts>([
		["handed", IDLE],
		// A person wrote to it, and it has two subagents at it.
		["asked", { ...IDLE, run: "busy", busy: 3 }],
		["idle", IDLE],
	]);
	assert.deepEqual(
		working(plan, facts).map(({ name }) => name),
		["handed", "asked"],
	);
	assert.deepEqual([isBusy({ run: "idle", busy: 1 }), isBusy(IDLE), isBusy(undefined)], [true, false, false]);
});

it("dates a failure by when it was seen, so that a first run failing at once still needs the person", () => {
	// Its session's last message is its making: before the worker was written down as started.
	const failed = withNews(
		board(worker("a", { startedAt: 50 })),
		"a",
		{ ...IDLE, run: "failed", touchedAt: 40 },
		[],
		100,
		"model_error",
	);
	assert.deepEqual(failed.workers[0]?.last, { kind: "failed", at: 100, said: "model_error" });
	assert.equal(failed.workers[0]?.seen.ended, 40, "the same failure again is still no news");
	assert.equal(withNews(failed, "a", { ...IDLE, run: "failed", touchedAt: 40 }, [], 200, "model_error"), failed);
	assert.deepEqual(
		overviewOf(failed).needs.workers.map(({ name }) => name),
		["a"],
	);
});

it("marks an answer to what a person wrote to the worker themselves", () => {
	const answers = [
		{ at: 8, said: "As you told me.", person: false },
		{ at: 9, said: "Blue, as the person chose.", person: true },
	];
	const one = withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, answers.slice(1), 100);
	assert.deepEqual(one.workers[0]?.news, [
		{ kind: "finished", at: 9, said: "Blue, as the person chose.", person: true },
	]);
	assert.match(
		batched(one, "b", 200, PACE).batch?.text ?? "",
		/^- finished, answering the person · "a" \(a\): "Blue, as the person chose\."$/m,
	);
	const both = withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, answers, 100);
	assert.match(
		batched(both, "b", 200, PACE).batch?.text ?? "",
		/^- finished, answering the person · "a" \(a\): 2 since you last heard, oldest first: finished "As you told me\.", then finished, answering the person "Blue, as the person chose\."$/m,
	);
	assert.equal(both.workers[0]?.last?.said, "Blue, as the person chose.");
});

it("gives back the place of a worker that was only seen at work, once its session rests", () => {
	const AT_WORK: Facts = { ...IDLE, busy: 1 };
	const idle = board(worker("a", { awaiting: false, handed: false, startedAt: 5 }));
	// A person wrote to one of its subagents: at work, though nobody here handed it anything.
	const seen = withSeenAtWork(idle, "a", 100);
	assert.deepEqual(
		[seen.workers[0]?.awaiting, seen.workers[0]?.handed, seen.workers[0]?.startedAt],
		[true, false, 100],
	);
	assert.equal(withSeenAtWork(seen, "a", 200), seen);
	assert.equal(withRest(seen, "a", AT_WORK), seen, "still at it");
	// The subagent is done and the main agent said nothing new: no news will ever come of it.
	const rests = withRest(seen, "a", IDLE);
	assert.deepEqual([rests.workers[0]?.awaiting, rests.workers[0]?.handed, rests.newsAt], [false, false, null]);
	assert.deepEqual(working(rests, new Map([["a", IDLE]])), []);

	// Work the coordinator handed out counts until its news comes: its run may not have begun yet.
	const handed = board(worker("a"));
	assert.equal(handed.workers[0]?.handed, true);
	assert.equal(withRest(handed, "a", IDLE), handed);
	// Told something while seen at work: handed work from then on.
	const told = withMessage(seen, "a", { id: "tell:1", text: "And the logout?" }, 150);
	assert.deepEqual([told.workers[0]?.handed, told.workers[0]?.startedAt], [true, 100]);
	assert.equal(
		withRest({ ...told, workers: told.workers.map((each) => ({ ...each, outgoing: [] })) }, "a", IDLE).workers[0]
			?.awaiting,
		true,
	);
	// News ends either kind.
	const done = withNews(seen, "a", { ...IDLE, answeredAt: 9 }, [{ at: 9, said: "Done." }], 200);
	assert.deepEqual([done.workers[0]?.awaiting, done.workers[0]?.handed], [false, false]);
	assert.equal(
		planOf(secondFrom(handed)).workers[0]?.handed,
		true,
		"what an earlier version had at work was handed out",
	);
});

it("keeps the coordinator's own stop quiet, and tells a person's", () => {
	const stop: Facts = { ...IDLE, run: "stopped", touchedAt: 5 };
	const own = withNews(board(worker("a", { stopping: true })), "a", stop, [], 100);
	assert.deepEqual([own.newsAt, own.workers[0]?.news, own.workers[0]?.awaiting], [null, [], false]);
	assert.equal(withNews(board(worker("a")), "a", stop, [], 100).workers[0]?.news.length, 1);
});

it("waits for the turn, the gathering and the gap; a failure breaks the gap", () => {
	const done = {
		...withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, [{ at: 9, said: "Done" }], 100),
		batchedAt: 90,
	};
	assert.equal(due(done, REST, 104, PACE), false, "gathers");
	assert.equal(due(done, REST, 110, PACE), false, "keeps the gap");
	assert.equal(due(done, REST, 150, PACE), true);
	assert.equal(due(done, { ...REST, run: "busy" }, 150, PACE), false);
	assert.equal(due(done, { ...REST, run: "stopped" }, 150, PACE), false);
	const failed = {
		...withNews(board(worker("a")), "a", { ...IDLE, run: "failed", touchedAt: 9 }, [], 100, "x"),
		batchedAt: 90,
	};
	assert.equal(due(failed, REST, 110, PACE), true);
});

it("is one bounded message however many workers there are, failures first", () => {
	const many = Array.from({ length: 50 }, (_, n) => {
		const last = { kind: n === 49 ? "failed" : "finished", at: n, said: 'He said "hi"\n'.repeat(500) } as const;
		return worker(`w${n}`, { awaiting: false, last, news: [{ ...last, person: false }] });
	});
	const next = batched({ ...board(...many), newsAt: 1 }, "b", 100);
	const text = next.batch?.text ?? "";
	assert.ok(text.length < 5_000, String(text.length));
	assert.match(text, /^- failed · "w49"/m);
	assert.match(
		text,
		/^- and 42 more: list has each worker's last news, report with last reads a worker's earlier answers\.$/m,
	);
	assert.equal(text.split("\n").length, 11, "a worker's line breaks stay in its line");
	assert.deepEqual([next.batch?.wake.items.length, next.batch?.wake.more], [8, 42]);
	assert.ok(next.workers.every(({ news }) => news.length === 0));
});

it("tells all a worker came to since the last batch in one line, each with its share of it", () => {
	const answer = (plan: Plan, at: number, said: string) =>
		withNews(plan, "a", { ...IDLE, answeredAt: at }, [{ at, said }], 100);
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
		[],
		100,
		"The model refused.",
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

it("lets a worker go whose session a person archived or deleted, tells of it once, and takes a restored one back", () => {
	const queued = [{ id: "tell:1", text: "And the logout?" }];
	const plan = {
		...board(worker("a", { goal: "themes", note: "Mapping", outgoing: queued }), worker("b", { goal: "themes" })),
		goals: [goal("themes", { nudged: true })],
	};
	const archived = withAway(plan, "a", "archived", 100);
	const [a] = archived.workers;
	assert.deepEqual([a?.away, a?.awaiting, a?.note, a?.outgoing], ["archived", false, "", queued], "what waits stays");
	assert.deepEqual([a?.news, archived.newsAt], [[{ kind: "archived", at: 100, said: "", person: false }], 100]);
	assert.equal(archived.goals[0]?.nudged, false, "something moved on its goal");
	assert.equal(withAway(archived, "a", "archived", 200), archived, "the same again is no news");
	assert.equal(due({ ...archived, batchedAt: 90 }, REST, 110, PACE), true, "it does not wait for the gap");

	const told = batched(archived, "b", 200, PACE);
	assert.match(
		told.batch?.text ?? "",
		/^- archived · "a" \(a\): its session was archived\. .*it may have answered since you last heard; .*until a person restores it \(1 message of yours waits for it\)\. Start another worker for what is left, or ask the person\. · goal themes/m,
	);
	assert.deepEqual(
		told.batch?.wake.items.map(({ kind, said }) => [kind, said]),
		[["stopped", "Its session was archived."]],
		"as the transcript draws it",
	);
	assert.equal(batched({ ...told, batch: null }, "c", 300, PACE).batch, null, "once");
	assert.match(
		awayRefusal(told.workers[0] as Worker) ?? "",
		/^a is archived: .* until a person restores it\. Start another worker/,
	);
	const state = stateText(told);
	assert.match(state, /Working \(1 of 4\):\n- "b" \(b\)/);
	assert.match(
		state,
		/Idle, each still has its whole conversation; tell goes on with it: none\nTheir session was archived or deleted: /,
	);
	assert.match(state, /- "a" \(a\) · goal themes · archived · last reported ""/);

	const deleted = withAway(archived, "a", "deleted", 300);
	assert.deepEqual(
		[deleted.workers[0]?.away, deleted.workers[0]?.outgoing, deleted.workers[0]?.news.map(({ kind }) => kind)],
		["deleted", [], ["deleted"]],
		"deleted from the archive: it never reads what waited, and only that is told",
	);
	assert.match(
		batched(deleted, "b", 400, PACE).batch?.text ?? "",
		/^- deleted · "a" \(a\): its session was deleted, with anything you sent/m,
	);
	assert.match(awayRefusal(deleted.workers[0] as Worker) ?? "", /^a was deleted: /);

	const back = withBack(archived, "a", 500);
	assert.deepEqual(
		[
			back.workers[0]?.away,
			back.workers[0]?.awaiting,
			back.workers[0]?.startedAt,
			back.workers[0]?.news,
			back.newsAt,
		],
		[null, true, 500, [], null],
		"at work on what waited for it; that it was away is no news any more",
	);
	assert.equal(withBack(told, "a", 500).workers[0]?.awaiting, true);
	assert.equal(withBack(withAway(board(worker("a")), "a", "archived", 100), "a", 500).workers[0]?.awaiting, false);
	assert.equal(withBack(plan, "a", 500), plan);
	assert.equal(awayRefusal(plan.workers[0] as Worker), undefined);

	const answered = withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, [{ at: 9, said: "Done." }], 100);
	const both = batched(withAway(answered, "a", "archived", 110), "b", 200, PACE);
	assert.match(
		both.batch?.text ?? "",
		/^- archived · "a" \(a\): 2 since you last heard, oldest first: finished "Done\.", then archived: its session was archived\./m,
	);
	assert.equal(both.batch?.wake.items[0]?.said, "Done. → Its session was archived.");
});

it("tells a coordinator session made anew that it took over, once, with its first wake-up", () => {
	const SAYS =
		/^You are a new coordinator session: the one before was deleted, .* Your rules are the ones this plugin ships: if the person had changed the rules of the session before, those changes went with it, so ask them once whether they had\.\nWorker news \(1\)/;
	const plan = withNews(board(worker("a")), "a", { ...IDLE, answeredAt: 9 }, [{ at: 9, said: "Done." }], 100);
	const next = takenOver(plan, "n" as Session, 100);
	assert.deepEqual([next.coordinator, next.takeover, next.batch], ["n", "unsaid", null]);
	const told = batched(next, "b", 200, PACE);
	assert.match(told.batch?.text ?? "", SAYS);
	assert.equal(told.takeover, "none");
	const again = withNews({ ...told, batch: null }, "a", { ...IDLE, answeredAt: 10 }, [{ at: 10, said: "More." }], 300);
	assert.match(batched(again, "c", 400, PACE).batch?.text ?? "", /^Worker news \(1\)/);

	// A batch on its way to the deleted session goes to the new one, and says it.
	const waiting = takenOver(batched(plan, "b", 200, PACE), "n" as Session, 300);
	assert.match(waiting.batch?.text ?? "", SAYS);
	assert.deepEqual([waiting.batch?.id, waiting.takeover], ["b", "none"]);
	assert.equal(takenOver(waiting, "m" as Session, 400).batch?.text, waiting.batch?.text, "said once");
});

it("lets an idle worker go without a word, and re-dates no goal that is closed", () => {
	const last = { kind: "finished", at: 7, said: "Done." } as const;
	const plan = {
		...board(worker("idle", { goal: "over", awaiting: false, last })),
		goals: [goal("over", { state: "done", updatedAt: 5 })],
	};
	for (const how of ["archived", "deleted"] as const) {
		const gone = withAway(plan, "idle", how, 100);
		assert.deepEqual(
			[gone.workers[0]?.away, gone.workers[0]?.news, gone.newsAt],
			[how, [], null],
			"heard and at rest: nothing to tell",
		);
		assert.equal(gone.goals[0]?.updatedAt, 5, "its goal was done long ago");
		assert.equal(due(gone, REST, 10_000, PACE), false);
		assert.match(stateText(gone), new RegExp(`- "idle" \\(idle\\) · goal over · ${how} · last reported "Done\\."`));
	}
	// What the coordinator has not heard, was waiting to send, or had at work, is worth a line.
	const told = ({ kind }: { kind: string }) => kind;
	const unheard = withAway(
		board(worker("a", { awaiting: false, last, news: [{ ...last, person: false }] })),
		"a",
		"archived",
		100,
	);
	assert.deepEqual(unheard.workers[0]?.news.map(told), ["finished", "archived"]);
	const queued = withAway(
		board(worker("a", { awaiting: false, outgoing: [{ id: "t", text: "x" }] })),
		"a",
		"deleted",
		100,
	);
	assert.deepEqual(queued.workers[0]?.news.map(told), ["deleted"]);
	assert.deepEqual(withAway(board(worker("a")), "a", "archived", 100).workers[0]?.news.map(told), ["archived"]);
	// Deleted from the archive later: silent if its archiving was heard, the one line if it was not.
	assert.deepEqual(
		withAway(batched(withAway(board(worker("a")), "a", "archived", 100), "b", 200, PACE), "a", "deleted", 300)
			.workers[0]?.news,
		[],
	);
	assert.deepEqual(
		withAway(withAway(board(worker("a")), "a", "archived", 100), "a", "deleted", 300).workers[0]?.news.map(told),
		["deleted"],
	);

	// A message that crossed with a silent archive or delete is news after all: the coordinator thinks it was sent.
	const message = { id: "tell:1", text: "And the logout?" };
	const idle = board(worker("a", { awaiting: false, last }));
	const crossed = withMessage(withAway(idle, "a", "archived", 100), "a", message, 110);
	assert.deepEqual(
		[crossed.workers[0]?.outgoing, crossed.workers[0]?.awaiting, crossed.workers[0]?.news.map(told), crossed.newsAt],
		[[message], false, ["archived"], 110],
	);
	assert.equal(withMessage(crossed, "a", message, 120), crossed, "the same message again is not queued twice");
	const lost = withMessage(withAway(idle, "a", "deleted", 100), "a", message, 110);
	assert.deepEqual([lost.workers[0]?.outgoing, lost.workers[0]?.news.map(told)], [[], ["deleted"]]);
	const sent = withMessage(idle, "a", message, 110);
	assert.deepEqual(
		[sent.workers[0]?.outgoing, sent.workers[0]?.awaiting, sent.workers[0]?.startedAt, sent.newsAt],
		[[message], true, 110, null],
		"to a worker that is there: at work from then on",
	);

	const done = withNews(
		{ ...board(worker("late", { goal: "over" })), goals: [goal("over", { state: "done", updatedAt: 5 })] },
		"late",
		{ ...IDLE, answeredAt: 9 },
		[{ at: 9, said: "Also done." }],
		100,
	);
	assert.equal(done.goals[0]?.updatedAt, 5, "news of a worker on a closed goal leaves the goal's date");
});

it("has a question the person never answered asked again, by a coordinator session made anew too", () => {
	const asked = goal("mint", {
		state: "waiting",
		ask: "Mint or\nEverforest?",
		request: "r1",
		next: "Map it",
		nudged: true,
	});
	const plan = { ...board(), goals: [asked, goal("open"), goal("said", { state: "waiting", ask: "Why?" })] };
	const again = unanswered(plan, "mint", 100);
	assert.deepEqual(again.goals[0], {
		...asked,
		state: "active",
		next: "Ask the person again, they have not answered: Mint or Everforest?",
		ask: "",
		request: "",
		nudged: false,
		updatedAt: 100,
	});
	assert.equal(unanswered(plan, "open", 100), plan, "only one that waits");
	// Withdrawn by the coordinator itself: nobody failed to answer.
	assert.equal(
		unanswered(plan, "mint", 100, "withdrawn").goals[0]?.next,
		"Your question was withdrawn before the person answered: ask again if you still need it: Mint or Everforest?",
	);
	assert.ok(
		(unanswered({ ...plan, goals: [{ ...asked, ask: "x".repeat(500) }] }, "mint", 100).goals[0]?.next.length ?? 0) <=
			300,
	);
	// Its question cards went with the deleted session: a goal that waited on one is the new session's to ask again.
	// One asked in words alone still shows its question, in project_state too.
	const over = takenOver(plan, "n" as Session, 100);
	assert.deepEqual(
		over.goals.map(({ state, next }) => [state, next]),
		[
			["active", "Ask the person again, they have not answered: Mint or Everforest?"],
			["active", "split it"],
			["waiting", "split it"],
		],
	);
});

it("says a worker's goal and the saved next step with its news", () => {
	const plan = { ...board(worker("a", { goal: "themes" })), goals: [goal("themes")] };
	const next = batched(
		withNews(plan, "a", { ...IDLE, answeredAt: 9 }, [{ at: 9, said: "Slice works" }], 100),
		"b",
		200,
		PACE,
	);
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
		[{ at: 9, said: "x" }],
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
	assert.match(text, /Getting on: end your turn; your whole answer is "✓"\./);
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
	const unheard = worker("a", { awaiting: false, last, news: [{ ...last, person: false }] });
	const second = secondFrom({ ...board(unheard, worker("b", { awaiting: false, last })), goals: [goal("themes")] });
	assert.deepEqual(
		second.workers.map((each) => each.unheard),
		[true, false],
	);
	const plan = planOf(second);
	assert.deepEqual(
		plan.workers.map(({ news, more }) => [news, more]),
		[
			[[{ ...last, person: false }], 0],
			[[], 0],
		],
	);
	assert.deepEqual([plan.goals, plan.model, plan.takeover], [[goal("themes")], null, "none"]);
	assert.deepEqual(secondFrom(plan), second);
	assert.match(batched({ ...plan, newsAt: 1 }, "b", 200, PACE).batch?.text ?? "", /- finished · "a" \(a\): "Done"/);
});

it("shows a person the coordinator's words of a brief, not what every worker is told", () => {
	const text = workerBrief("Mapper", "Map the palettes.\n\nOne file each.", "Themes for Pi", goal("themes"));
	assert.match(text, /You are the worker "Mapper"/);
	assert.equal(ownWords(text), "Map the palettes.\n\nOne file each.");
	assert.equal(ownWords("A message of its own"), "A message of its own");
});
