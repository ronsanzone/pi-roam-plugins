// Jobs on a session's worker, through Durable, so each survives a restart of the worker or the server in the middle.
// One rule: what a job started is written down under its id in the commit that starts it, so asking again finds it.
// - A prompt to the session's agent is an input of the main conversation.
// - Everything else runs in one conversation per automation, listed as a subagent so that people can read it. One for
//   each run would be simpler, but Pi writes about 14 KB per subagent, archived or not, whenever a worker starts.
//   - A prompt to a new agent resets that conversation first: the agent sees nothing from before.
//   - Shell and code are a tool call without a model: an assistant entry holding the call, and Durable's own tool task
//     on it. So they have the agent's tools, hooks and stops, and people read them as any other call.
import {
	allow,
	awaitWithContext,
	type Context,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	type JsonValue,
	type PiRoamPrincipal,
	type RegistryValue,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type InputAuthor,
	inputDraft,
	type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import {
	AssistantEntry,
	CODEMODE_TOOL_NAME,
	type ConversationId,
	defineDoc,
	defineExtension,
	defineTask,
	type EntryId,
	LiveDoc,
	ResetEntry,
	type SubmissionId,
	type SubmissionRecord,
	type TaskId,
	ToolTask,
	type ToolTaskResult,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { type AutomationId, type CodeResult, TroubleEntry, WokenEntry } from "./contract.ts";
import { modelOf } from "./models.ts";
import { type Begun, type Ended, type Job, Runner } from "./own.ts";
import { wakePlugin } from "./plugin.ts";
import { isOwn, resultOf, withEvent } from "./rules.ts";

type Scope = Ctx<PiRoamPrincipal>;
/** What a job started: a tool call's task, or an agent's input, in the automation's conversation at `entry`. */
type Started = { conversation: number; task?: number; entry?: number };
type Kept = { runs: Record<string, Started>; talks: Record<string, number>; stopped?: Record<string, true> };
/**
 * The jobs the server hasn't heard the end of, each automation's conversation, and the jobs stopped before anything of
 * them was written down: what starts one looks there in the same commit, or right after.
 */
const JobsDoc = defineDoc<Kept>({
	kind: wakePlugin.id("runs"),
	version: 2,
	scope: "session",
	initial: () => ({ runs: {}, talks: {} }),
	migrate: (old) => ({
		runs: { ...((old.runs ?? {}) as Kept["runs"]) },
		talks: { ...((old.scripts ?? {}) as Kept["talks"]) },
	}),
	checkpointWhen: () => true,
});

/** Stopped before it started. */
class StoppedEarly extends Error {}
/**
 * The jobs whose automation an agent of this session deleted, and that agent's conversation: what it is answering itself
 * isn't cut off. In memory alone: it deletes in the middle of a call, which no restart outlives.
 */
export const deletedBy = new Map<string, ConversationId>();

/** Owns an automation's conversation, in the background of the main one: a Stop there never reaches it. */
const Anchor = defineTask<null, { phase: "done" }, null>({
	name: wakePlugin.id("anchor"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_anchor, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
	},
	abort: (_anchor, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});
/** What the jobs need in every conversation. */
export const runnerExtension = defineExtension({ name: wakePlugin.id("runs"), tasks: [Anchor] });

const FREE = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

/** Where a call works: the session's harness, what its people chose, and its main conversation. */
type Place = {
	readonly open: OpenHarness;
	readonly settings: RegistryValue<unknown>;
	readonly main: ConversationId;
};

export function serveRunner(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Runner,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const at = async (ctx: Context): Promise<Place> => {
				const open = (await until(harness, (value) => value !== undefined, ctx))!;
				await open.ready(ctx);
				const known = (await until(settings, (value) => value?.known === true, ctx)) as KnownSettings;
				return { open, settings, main: conversationId(known.main) };
			};
			/** `work`, whose failure is what the job came to; one cut off from outside is asked for again. */
			const tried = async <T>(ctx: Scope, work: (place: Place) => Promise<T>, failed: (error: unknown) => T) => {
				const place = await at(ctx);
				try {
					return await work(place);
				} catch (error) {
					if (ctx.abortSignal?.aborted === true || place.open.closing) throw error;
					return failed(error);
				}
			};
			return {
				start: (job, ctx) =>
					tried(
						ctx,
						(place) => begin(job, place, ctx),
						// `finish` meets it again and says it.
						() => ELSEWHERE,
					),
				finish: (job, ctx) => tried(ctx, (place) => limited(job, place, ctx), threw),
				stop: async ({ id }, ctx) => stop(id, await at(ctx), ctx),
				forget: async ({ id }, ctx) => {
					deletedBy.delete(id);
					await keep(
						await at(ctx),
						(doc) => {
							delete doc.runs[id];
							delete doc.stopped?.[id];
						},
						ctx,
					);
					return null;
				},
				tell: async (trouble, ctx) => {
					await tell(trouble, await at(ctx), ctx);
					return null;
				},
				gone: async ({ automation }, ctx) => {
					await keep(await at(ctx), (doc) => void delete doc.talks[automation], ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("wake: a job is the server's")),
		},
	);
}

const ELSEWHERE: Begun = { conversation: null, entry: null };
const failed = (said: string): Ended => ({ state: "failed", said });
const threw = (error: unknown): Ended =>
	error instanceof StoppedEarly
		? { state: "stopped", said: "" }
		: failed(error instanceof Error ? error.message : String(error));
const keep = <T>({ open }: Place, change: (doc: Kept) => T, ctx: Scope): Promise<T> =>
	open.durable.commit(async (tx) => change(await tx.doc(JobsDoc)), ctx);

/** Starts `job` unless it is started: where it runs. */
async function begin(job: Job, place: Place, ctx: Scope): Promise<Begun> {
	await goOn(job, place, ctx);
	if (isOwn(job.action)) {
		await askOwn(job, place, ctx);
		return ELSEWHERE;
	}
	const { conversation, entry } = await started(job, place, ctx);
	return { conversation: conversationKey(conversation as ConversationId), entry: entry ?? null };
}

/** What `job` comes to, stopped once its time is up. */
async function limited(job: Job, place: Place, ctx: Scope): Promise<Ended> {
	if (job.until === null) return finish(job, place, ctx);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cut = false;
	let over = false;
	/** Tried again until it holds: what is just being started can't be stopped yet. */
	const stop = async () => {
		cut = (await stopJob(job.id, place, ctx).catch(() => false)) || cut;
		if (!over) timer = setTimeout(stop, 2_000);
	};
	timer = setTimeout(stop, Math.max(0, job.until - Date.now()));
	try {
		const ended = await finish(job, place, ctx);
		// Asked late, it may have ended in time.
		return cut && ended.state === "stopped"
			? failed([ended.said, "It took longer than it may."].filter(Boolean).join("\n"))
			: ended;
	} finally {
		over = true;
		clearTimeout(timer);
	}
}

async function finish(job: Job, place: Place, ctx: Scope): Promise<Ended> {
	const { open, main } = place;
	const { action } = job;
	if (isOwn(action)) {
		await askOwn(job, place, ctx);
		return answerTo(open, main, (await inputOf(job, main, place, ctx))!.id, ctx);
	}
	const run = await started(job, place, ctx);
	const conversation = run.conversation as ConversationId;
	if (action.kind === "prompt") {
		const ended = await answerTo(open, conversation, (await inputOf(job, conversation, place, ctx))!.id, ctx);
		// One that failed stays in sight, until the next that doesn't.
		if (ended.state === "done") await shelve(place, conversation, true, ctx);
		return ended;
	}
	const called = await resultOfCall(run, place, ctx);
	return action.kind === "shell" ? shellEnd(called) : named(codeEnd(job.id, called), place, ctx);
}

/** What code came to, a model it named by its id found. */
async function named(ended: Ended, { open }: Place, ctx: Scope): Promise<Ended> {
	const result = ended.result as CodeResult | undefined;
	const to = result?.send?.to;
	if (to?.kind !== "fresh" || to.model === undefined) return ended;
	const model = await modelOf(to.model, open.objects!.here, ctx);
	return { ...ended, result: { ...result, send: { ...result!.send, to: { ...to, model } } } as JsonValue };
}

/** Stops job `id`, by hand or as its automation is deleted: now, or as it starts. */
async function stop(id: string, place: Place, ctx: Scope): Promise<boolean> {
	const by = deletedBy.get(id);
	if (by !== undefined && (await isAnswering(by, id, place, ctx))) return false;
	await keep(
		place,
		(doc) => {
			if (doc.runs[id] === undefined) doc.stopped = { ...doc.stopped, [id]: true };
		},
		ctx,
	);
	return stopJob(id, place, ctx);
}
const isStopped = ({ id }: Pick<Job, "id">, place: Place, ctx: Scope) =>
	keep(place, ({ stopped }) => stopped?.[id] === true, ctx);

/** Stops job `id`: what it started, or a prompt to the session's agent that waits or is being answered. */
async function stopJob(id: string, place: Place, ctx: Scope): Promise<boolean> {
	const { open, main } = place;
	const run = await keep(place, ({ runs }) => (runs[id] === undefined ? undefined : { ...runs[id] }), ctx);
	if (run?.task !== undefined) {
		return (await open.durable.abortTask(run.task as TaskId, ctx)) === "marked";
	}
	const conversation = run === undefined ? main : (run.conversation as ConversationId);
	const input = await inputOf({ id }, conversation, place, ctx);
	if (input === undefined || input.status === "done" || input.status === "unanswered") return false;
	if (input.status === "queued" && (await open.durable.abortSubmission(input.id, ctx)) === "aborted") return true;
	if (!(await isAnswering(conversation, id, place, ctx))) return false;
	await stopConversation(open, conversationKey(conversation), ctx);
	return true;
}

/** Whether `conversation` is at work on the prompt of job `id`. */
async function isAnswering(conversation: ConversationId, id: string, place: Place, ctx: Scope): Promise<boolean> {
	const input = await inputOf({ id }, conversation, place, ctx);
	const live = await place.open.durable.snapshot(LiveDoc, conversation, ctx);
	return input !== undefined && live?.run?.inputs.includes(input.id) === true;
}

/** Tells the session's people, starting nothing: a line in its transcript, and Reach's notice where there is one. */
async function tell(
	{
		id,
		automation,
		name,
		why,
		said,
	}: { id: string; automation: AutomationId; name: string; why: string; said: string },
	place: Place,
	ctx: Scope,
): Promise<void> {
	const conversation = (await place.open.durable.conversation(place.main, ctx))!;
	const data = { automation, name, why, said };
	await conversation.submit(
		{ type: "write", entry: { kind: TroubleEntry.kind, data }, requestId: `${id}:trouble` },
		ctx,
	);
	const notice = { title: name.slice(0, 80), text: [why, said].filter(Boolean).join(": ").slice(0, 400) };
	const say = "ronsanzone__reach__notices__say";
	const code = `if (ALL_TOOLS.some(({ name }) => name === "${say}")) await tools.${say}(${JSON.stringify(notice)});`;
	const job = {
		id: `${id}:notice`,
		// Beside the automation's own conversation, whose end is the run that failed.
		automation: "notices" as AutomationId,
		name: "Automation notices",
		action: { kind: "code", code },
		input: null,
		text: "",
		until: null,
	} as const;
	await resultOfCall(await started(job, place, ctx), place, ctx);
	await keep(place, ({ runs }) => void delete runs[job.id], ctx);
}

// ---- the automation's conversation

/** The automation's conversation, listed as a subagent named as it is, or as near to it as is free. */
async function talkOf(job: Job, place: Place, ctx: Scope): Promise<ConversationId> {
	const { open, main } = place;
	const id = await open.durable.commit(async (tx) => {
		const doc = await tx.doc(JobsDoc);
		const there = doc.talks[job.automation];
		if (there !== undefined) return there as ConversationId;
		const ownership = { kind: "conversation" } as const;
		const anchor = await tx.createTask(Anchor, null, { ownership, conversationId: main, background: true });
		const made = (await tx.createConversation({ ownership: { kind: "task", taskId: anchor } })).id;
		doc.talks[job.automation] = made;
		return made;
	}, ctx);
	const key = conversationKey(id);
	if (choicesOf(place, key)?.name !== undefined) return id;
	const agent = agentOf(place, "spawn");
	if (agent === undefined) throw new Error("This session's agents may not start others.");
	try {
		await agent.addAgent({ conversation: key, name: job.name }, ctx);
	} catch (error) {
		if (!/name/i.test(String(error))) throw error;
		await agent.addAgent({ conversation: key, name: `${job.name} ${key}` }, ctx);
	}
	await until(place.settings, () => choicesOf(place, key)?.name !== undefined, ctx);
	// It is no agent anyone writes to, but for one at work or one that failed.
	await shelve(place, id, true, ctx);
	return id;
}

const choicesOf = ({ settings }: Place, key: ConversationKey) =>
	(settings.value as KnownSettings).conversations.get(key);
const agentOf = <T extends "spawn" | "archive" | "configure">({ open }: Place, tick: T) =>
	open.objects === undefined ? undefined : withTicks(open.objects.agent, tick);

/** Puts the conversation away, or brings it back. */
async function shelve(place: Place, conversation: ConversationId, archived: boolean, ctx: Scope): Promise<void> {
	const key = conversationKey(conversation);
	const is = () => choicesOf(place, key)?.archived === true;
	if (is() === archived) return;
	const agent = agentOf(place, "archive");
	if (agent === undefined) return;
	await agent.archiveAgent({ conversation: key, archived }, ctx);
	await until(place.settings, () => is() === archived, ctx);
}

/** Gives the conversation `model`, or the main one's as it is now. */
async function setModel(
	place: Place,
	conversation: ConversationId,
	model: ModelChoice | null,
	ctx: Scope,
): Promise<void> {
	const key = conversationKey(conversation);
	const known = place.settings.value as KnownSettings;
	const wanted = model ?? known.conversations.get(known.main)?.model ?? known.model;
	const same = (now: ModelChoice | null | undefined) => JSON.stringify(now ?? null) === JSON.stringify(wanted);
	if (same(choicesOf(place, key)?.model)) return;
	const agent = agentOf(place, "configure");
	if (agent === undefined) throw new Error("This session's agents may not choose a model.");
	await agent.setModel({ conversation: key, model: wanted }, ctx);
	await until(place.settings, () => same(choicesOf(place, key)?.model), ctx);
}

// ---- starting

/** What `job` started, started now if it isn't written down yet. */
async function started(job: Job, place: Place, ctx: Scope): Promise<Started> {
	const { open } = place;
	const there = await keep(place, ({ runs }) => (runs[job.id] === undefined ? undefined : { ...runs[job.id]! }), ctx);
	if (there !== undefined) return there;
	const { action } = job;
	const conversation = await talkOf(job, place, ctx);
	if (action.kind !== "prompt") {
		const [tool, args] =
			action.kind === "shell"
				? ["bash", { command: job.event === undefined ? action.command : withEvent(action.command, job.event) }]
				: [CODEMODE_TOOL_NAME, { code: program(action.code, job.input, job.id) }];
		const run = await open.durable.commit((tx) => startCall(tx, job.id, conversation, tool, args), ctx);
		open.durable.resume();
		return run;
	}
	await shelve(place, conversation, false, ctx);
	await setModel(place, conversation, action.to.kind === "fresh" ? (action.to.model ?? null) : null, ctx);
	await open.ready(ctx);
	if (await isStopped(job, place, ctx)) throw new StoppedEarly();
	const talk = (await open.durable.conversation(conversation, ctx))!;
	// Each under an id of its own: a crash between them starts neither twice.
	await talk.submit(
		{ type: "write", entry: { kind: ResetEntry.kind, head: "self" }, requestId: `${requestOf(job)}:reset` },
		ctx,
	);
	await talk.submit({ ...inputDraft(authorOf(job), job.text, []), requestId: requestOf(job) }, ctx);
	const entry = (await inputOf(job, conversation, place, ctx))?.entry;
	const run: Started = { conversation, ...(entry === undefined ? {} : { entry }) };
	await keep(
		place,
		({ runs }) => {
			runs[job.id] = { ...run };
		},
		ctx,
	);
	// Its stop may have come between: it found nothing to stop then.
	if (await isStopped(job, place, ctx)) await stopJob(job.id, place, ctx);
	return run;
}

/**
 * Goes on with a prompt whose model request failed as the last worker went away, before the server heard of it: a
 * request that asks the server for its key just then fails with "the link closed", which Pi counts as the model's
 * error and doesn't try again. The agent goes on after what it did, and does none of it twice. Once a job.
 */
async function goOn(job: Job, place: Place, ctx: Scope): Promise<void> {
	const { open, main } = place;
	if (job.action.kind !== "prompt") return;
	const run = await keep(place, ({ runs }) => runs[job.id]?.conversation, ctx);
	const id = isOwn(job.action) ? main : (run as ConversationId | undefined);
	if (id === undefined) return;
	const conversation = (await open.durable.conversation(id, ctx))!;
	await open.ready(ctx);
	await conversation.commit(async (tx) => {
		const input = await tx.submissionByRequest(id, requestOf(job));
		if (input === undefined || (await tx.submissionByRequest(id, againOf(job))) !== undefined) return;
		// Gone once anything else ran there.
		const { run: busy, runFailure } = await tx.doc(LiveDoc, id);
		if (busy !== undefined || runFailure?.reason !== "model_error" || !runFailure.inputs.includes(input.id)) return;
		await conversation.admit(tx, { type: "continue", requestId: againOf(job) });
	}, ctx);
}

/** Writes a call of `tool`, as the session's agent would make it, and its task. */
async function startCall(
	tx: Tx,
	id: string,
	conversation: ConversationId,
	tool: string,
	args: { readonly [name: string]: JsonValue },
): Promise<Started> {
	const { runs, stopped } = await tx.doc(JobsDoc);
	if (runs[id] !== undefined) return { ...runs[id] };
	if (stopped?.[id] === true) throw new StoppedEarly();
	const entry = await tx.appendEntry(AssistantEntry, conversation, {
		model: [
			{
				role: "assistant",
				content: [{ type: "toolCall", id, name: tool, arguments: args }],
				api: "automation",
				provider: "automation",
				model: "none",
				usage: FREE,
				stopReason: "toolUse",
				timestamp: Date.now(),
			},
		],
	});
	const task = await tx.createTask(
		ToolTask,
		{ kind: "model", assistant: entry.id, callId: id },
		{ ownership: { kind: "conversation" }, conversationId: conversation, background: false },
	);
	// Its place among the calls under way, where what it prints is kept until it ends: for who opens it meanwhile, and in
	// what is left of one that is stopped.
	const live = await tx.doc(LiveDoc, conversation);
	live.tools = [{ callId: id, name: tool, status: "pending", taskId: task }];
	runs[id] = { conversation, task, entry: entry.id };
	return { conversation, task, entry: entry.id };
}

const authorOf = ({ name }: Job): InputAuthor => ({ kind: "plugin", plugin: wakePlugin.name, name });
/** As the server's own sends name theirs, so a run begun by version 0.1 is found and not sent twice. */
const requestOf = ({ id }: Pick<Job, "id">) => `inputs:plugin:${wakePlugin.name}:${id}`;

const againOf = (job: Pick<Job, "id">) => `${requestOf(job)}:again`;

async function askOwn(job: Job, place: Place, ctx: Scope): Promise<void> {
	const { open, main } = place;
	if ((await isStopped(job, place, ctx)) && (await inputOf(job, main, place, ctx)) === undefined)
		throw new StoppedEarly();
	const input = { text: job.text, author: authorOf(job), requestId: requestOf(job), whenBusy: "followUp" as const };
	// Cast: JSON on the wire, as the server made it.
	const entry = job.entry === undefined ? {} : { entry: { kind: WokenEntry.kind, data: job.entry as never } };
	await open.submit(undefined, { ...input, ...entry }, ctx);
	// Its stop may have come between: it found nothing to stop then.
	if (await isStopped(job, place, ctx)) await stopJob(job.id, place, ctx);
}

/** The input job `id` gave `conversation`, if it did, or what went on with it (`goOn`). */
const inputOf = (
	job: Pick<Job, "id">,
	conversation: ConversationId,
	{ open }: Place,
	ctx: Scope,
): Promise<SubmissionRecord | undefined> =>
	open.durable.commit(
		async (tx) =>
			(await tx.submissionByRequest(conversation, againOf(job))) ??
			(await tx.submissionByRequest(conversation, requestOf(job))),
		ctx,
	);

// ---- ends

/** What input `id` of `conversation` came to. */
async function answerTo(
	{ durable }: OpenHarness,
	conversation: ConversationId,
	id: SubmissionId,
	ctx: Scope,
): Promise<Ended> {
	const settled = await awaitWithContext((await durable.submission(id, ctx))!.wait(ctx), ctx);
	if (settled.type !== "write" && settled.status === "done") {
		const message = await messageAt(durable, conversation, settled.answer, ctx);
		return { state: "done", said: textsOf(message).join("") };
	}
	const { reason, detail } = settled as { reason?: string; detail?: JsonValue };
	if (reason === "aborted") return { state: "stopped", said: "" };
	return failed([reason, typeof detail === "string" ? detail : ""].filter(Boolean).join(": ") || "no answer");
}

type Message = { readonly content?: unknown; readonly isError?: boolean };
const textsOf = (message: Message | undefined): string[] =>
	Array.isArray(message?.content)
		? message.content.flatMap((part: { type?: string; text?: string }) =>
				part.type === "text" ? [part.text ?? ""] : [],
			)
		: [];

async function messageAt(
	durable: OpenHarness["durable"],
	id: ConversationId,
	entry: EntryId,
	ctx: Scope,
): Promise<Message | undefined> {
	const conversation = (await durable.conversation(id, ctx))!;
	let cursor: Parameters<typeof conversation.entries>[2];
	do {
		const page = await conversation.entries({ order: "descending" }, 50, cursor, ctx);
		const found = page.items.find((each) => each.id === entry);
		if (found !== undefined) return found.model?.[0] as Message | undefined;
		cursor = page.next;
	} while (cursor !== undefined);
	return undefined;
}

type Called = { readonly stopped: boolean; readonly failed: boolean; readonly texts: readonly string[] };
async function resultOfCall({ conversation, task }: Started, { open }: Place, ctx: Scope): Promise<Called> {
	const { outcome } = (await open.durable.waitForTask(task as TaskId<ToolTaskResult>, ctx)).state;
	await open.durable.commit(async (tx) => {
		const live = await tx.doc(LiveDoc, conversation as ConversationId);
		if (live.tools?.every((slot) => slot.taskId === task)) delete live.tools;
	}, ctx);
	const receipt = "result" in outcome ? outcome.result : undefined;
	const message =
		receipt?.kind === "model"
			? await messageAt(open.durable, conversation as ConversationId, receipt.entryId, ctx)
			: undefined;
	return {
		stopped: outcome.status === "aborted",
		failed: outcome.status !== "completed" || message?.isError === true,
		texts: textsOf(message),
	};
}

/** The harness's marks around what went wrong, off. */
const plain = (texts: readonly string[]) =>
	texts
		.join("\n")
		.replace(/<\/?harness>\n?/g, "")
		.replace(/^\[error\] /gm, "")
		.replace(/^Script error:\n/m, "")
		.replace(/\n\n(No tool calls were made\.|Tool calls made before the failure .*)$/, "")
		.trim();

const shellEnd = ({ stopped, failed, texts }: Called): Ended => ({
	state: stopped ? "stopped" : failed ? "failed" : "done",
	said: plain(texts)
		.replace(/^Tool bash was aborted$/m, "")
		.replace(/^Tool bash was interrupted.*$/m, "Pi restarted while it ran. It isn't run again.")
		.trim(),
});

/** What code's result is marked with: the job's own id, which nothing it prints knows. */
const markOf = (id: string) => `automation-result-${id}`;
/** `body` with its input, answering what it returns behind a mark, after anything it printed. */
export const program = (body: string, input: JsonValue, id: string) =>
	`// @options: {"max_output_tokens": 20000}
const input = ${JSON.stringify(input)}; const { state, now, runs, event } = input ?? {};
const automationResult = await (async () => {
${body}
})();
return JSON.stringify({ "${markOf(id)}": automationResult ?? null });`;

/** Code's output taken apart: the line with its result, and what it printed, without the harness's own marks. */
export function printed(output: string, id: string): { readonly line: string | undefined; readonly said: string } {
	const lines = output.split("\n");
	const at = lines.findLastIndex((each) => each.startsWith(`{"${markOf(id)}":`));
	const said = lines.filter((each, n) => n !== at && !/^(<\/?console_output>|==> text \d+\/\d+ <==)$/.test(each));
	return { line: at < 0 ? undefined : lines[at], said: said.join("\n").trim() };
}

/** An error's stack, as the line of the code it came from: 3 lines come before it (`program`). */
const lined = (output: string) => {
	const line = Number(/^\s+at .*codemode\.js:(\d+)/m.exec(output)?.[1]) - 3;
	return `${output.replace(/\n\s+at .*/g, "")}${line > 0 ? ` (line ${line})` : ""}`;
};

function codeEnd(id: string, { stopped, failed: threw, texts }: Called): Ended {
	// The first text says how long it took.
	const output = plain(texts.length > 1 ? texts.slice(1) : texts);
	if (stopped) return { state: "stopped", said: "" };
	if (threw) return failed(lined(printed(output, id).said));
	const { line, said } = printed(output, id);
	let value: JsonValue = null;
	try {
		// None: a script that ended itself with `exit()` returned nothing.
		if (line !== undefined) value = JSON.parse(line)[markOf(id)];
		else if (/tokens truncated/.test(output)) return failed("The code printed too much to find what it returned.");
	} catch {
		return failed("What the code returned is too long.");
	}
	const result = resultOf(value);
	return typeof result === "string" ? failed(result) : { state: "done", said, result: result as JsonValue };
}
