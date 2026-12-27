// Runs on a session's worker, through Durable, so each survives a restart of the worker or the server in the middle.
// Three ways, one rule: what a run started is written down under its id in the commit that starts it, so asking again
// finds it.
// - A prompt to the session's agent is an input of the main conversation.
// - A prompt to a fresh agent is a subagent's first input; the subagent is registered as the session's agents may, and
//   put away once it answered.
// - Shell and code are a tool call without a model: an assistant entry holding the call, and Durable's own tool task on
//   it. So they have the agent's tools, hooks and stops, and people read them as any other call.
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
	type Submission,
	type SubmissionId,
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
import { WokenEntry } from "./contract.ts";
import { type Ended, type Job, Runner } from "./own.ts";
import { wakePlugin } from "./plugin.ts";
import { resultOf } from "./rules.ts";

type Scope = Ctx<PiRoamPrincipal>;
/** What a run started: a tool call's task, or a fresh agent's conversation. */
type Started = { conversation: number; task?: number };
/** The runs written down; the newest are kept, long after the server heard what they came to. */
const RUNS_KEPT = 50;
const RunsDoc = defineDoc<{ runs: Record<string, Started>; order: string[]; scripts: Record<string, number> }>({
	kind: wakePlugin.id("runs"),
	version: 1,
	scope: "session",
	initial: () => ({ runs: {}, order: [], scripts: {} }),
	checkpointWhen: () => true,
});

/** Owns a run's conversation, in the background of the main one: a Stop there never reaches it. */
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
/** What the runs need in every conversation. */
export const runnerExtension = defineExtension({ name: wakePlugin.id("runs"), tasks: [Anchor] });

const FREE = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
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
			return {
				run: async (job, ctx) => {
					const place = await at(ctx);
					try {
						return await limited(job, place, ctx, () => runJob(job, place, ctx));
					} catch (error) {
						// Cut off from outside: the server asks again. Anything else is what the run came to.
						if (ctx.abortSignal?.aborted === true || place.open.closing) throw error;
						return failed(error instanceof Error ? error.message : String(error), null);
					}
				},
				stop: async ({ id }, ctx) => {
					await stopRun(id, await at(ctx), ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("wake: a run is the server's")),
		},
	);
}

type Place = {
	readonly open: OpenHarness;
	readonly settings: RegistryValue<unknown>;
	readonly main: ConversationId;
};
const failed = (said: string, conversation: string | null): Ended => ({ state: "failed", said, conversation });

function runJob(job: Job, place: Place, ctx: Scope): Promise<Ended> {
	const { action } = job;
	switch (action.kind) {
		case "prompt":
			return action.to.kind === "session" ? ask(job, place, ctx) : askFresh(job, action.to.model, place, ctx);
		case "shell":
			return shell(job, action.command, place, ctx);
		case "code":
			return code(job, action.code, place, ctx);
	}
}

/** `work`, cut off once `job`'s time is up. */
async function limited(job: Job, place: Place, ctx: Scope, work: () => Promise<Ended>): Promise<Ended> {
	if (job.until === null) return work();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let late = false;
	const over = new Promise<void>((resolve) => {
		timer = setTimeout(
			() => {
				late = true;
				stopRun(job.id, place, ctx).then(resolve, resolve);
			},
			Math.max(0, job.until! - Date.now()),
		);
	});
	try {
		const ended = work();
		await Promise.race([ended.catch(() => {}), over]);
		const { said, conversation } = await ended;
		return late ? failed(`It took longer than it may.${said === "" ? "" : `\n${said}`}`, conversation) : await ended;
	} finally {
		clearTimeout(timer);
	}
}

/** Stops run `id`, if it runs in a conversation of its own; a prompt to the session's agent is a person's to stop. */
async function stopRun(id: string, { open }: Place, ctx: Scope): Promise<void> {
	const run = await open.durable.commit(async (tx) => {
		const found = (await tx.doc(RunsDoc)).runs[id];
		return found === undefined ? undefined : { ...found };
	}, ctx);
	if (run === undefined) return;
	if (run.task !== undefined) await open.durable.abortTask(run.task as TaskId, ctx);
	else await stopConversation(open, conversationKey(run.conversation as ConversationId), ctx);
}

/** What `id` started, started now by `start` if it isn't written down yet. */
const once = ({ open }: Place, id: string, start: (tx: Tx) => Promise<Started>, ctx: Scope): Promise<Started> =>
	open.durable.commit(async (tx) => {
		const doc = await tx.doc(RunsDoc);
		const there = doc.runs[id];
		if (there !== undefined) return { ...there };
		const started = await start(tx);
		doc.runs[id] = { ...started };
		doc.order.push(id);
		while (doc.order.length > RUNS_KEPT) delete doc.runs[doc.order.shift()!];
		return started;
	}, ctx);

async function newConversation(tx: Tx, main: ConversationId): Promise<ConversationId> {
	const ownership = { kind: "conversation" } as const;
	const anchor = await tx.createTask(Anchor, null, { ownership, conversationId: main, background: true });
	return (await tx.createConversation({ ownership: { kind: "task", taskId: anchor } })).id;
}

/** Lists `conversation` as a subagent of the session named `name`, or as near to it as is free. */
async function listed(
	{ open, settings }: Place,
	conversation: ConversationId,
	name: string,
	model: ModelChoice | undefined,
	ctx: Scope,
): Promise<void> {
	const key = conversationKey(conversation);
	const there = () => (settings.value as KnownSettings).conversations.get(key)?.name !== undefined;
	if (there()) return;
	const agent = open.objects === undefined ? undefined : withTicks(open.objects.agent, "spawn");
	if (agent === undefined) throw new Error("This session's agents may not start others.");
	const add = (as: string) =>
		agent.addAgent({ conversation: key, name: as, ...(model === undefined ? {} : { model }) }, ctx);
	try {
		await add(name);
	} catch (error) {
		if (!/name/i.test(String(error))) throw error;
		await add(`${name} ${key}`);
	}
	await until(settings, there, ctx);
	await open.ready(ctx);
}

async function putAway({ open }: Place, conversation: ConversationId, ctx: Scope): Promise<void> {
	const agent = open.objects === undefined ? undefined : withTicks(open.objects.agent, "archive");
	await agent?.archiveAgent({ conversation: conversationKey(conversation), archived: true }, ctx);
}

const authorOf = ({ name }: Job): InputAuthor => ({ kind: "plugin", plugin: wakePlugin.name, name });
/** As the server's own sends name theirs, so a run begun by version 1 is found and not sent twice. */
const requestOf = ({ id }: Job) => `inputs:plugin:${wakePlugin.name}:${id}`;

async function ask(job: Job, { open, main }: Place, ctx: Scope): Promise<Ended> {
	const input = { text: job.text, author: authorOf(job), requestId: requestOf(job), whenBusy: "followUp" as const };
	const id = await open.submit(
		undefined,
		// Cast: JSON on the wire, as the server made it.
		job.entry === undefined ? input : { ...input, entry: { kind: WokenEntry.kind, data: job.entry as never } },
		ctx,
	);
	return answerTo(open, main, id, null, ctx);
}

async function askFresh(job: Job, model: ModelChoice | undefined, place: Place, ctx: Scope): Promise<Ended> {
	const { open, main } = place;
	const run = await once(place, job.id, async (tx) => ({ conversation: await newConversation(tx, main) }), ctx);
	const id = run.conversation as ConversationId;
	await listed(place, id, job.name, model, ctx);
	const conversation = (await open.durable.conversation(id, ctx))!;
	const { id: input } = await conversation.submit(
		{ ...inputDraft(authorOf(job), job.text, []), requestId: requestOf(job) },
		ctx,
	);
	const ended = await answerTo(open, id, input, conversationKey(id), ctx);
	// One that failed stays in sight.
	if (ended.state === "done") await putAway(place, id, ctx);
	return ended;
}

/** What input `id` of `conversation` came to. */
async function answerTo(
	{ durable }: OpenHarness,
	conversation: ConversationId,
	id: SubmissionId,
	shown: string | null,
	ctx: Scope,
): Promise<Ended> {
	const submission: Submission = (await durable.submission(id, ctx))!;
	const settled = await awaitWithContext(submission.wait(ctx), ctx);
	if (settled.type === "input" && settled.status === "done")
		return { state: "done", said: await textAt(durable, conversation, settled.answer, ctx), conversation: shown };
	const { reason, detail } = settled as { reason?: string; detail?: JsonValue };
	if (reason === "aborted") return { state: "stopped", said: "", conversation: shown };
	return failed([reason, typeof detail === "string" ? detail : ""].filter(Boolean).join(": ") || "no answer", shown);
}

type Message = { readonly content?: unknown; readonly isError?: boolean };
const textsOf = ({ content }: Message): string[] =>
	Array.isArray(content)
		? content.flatMap((part: { type?: string; text?: string }) => (part.type === "text" ? [part.text ?? ""] : []))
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
const textAt = async (durable: OpenHarness["durable"], id: ConversationId, entry: EntryId, ctx: Scope) =>
	textsOf((await messageAt(durable, id, entry, ctx)) ?? {}).join("");

/** Runs `tool` as the session's agent would call it, without a model, in the automation's own conversation. */
async function call(job: Job, tool: string, args: { [name: string]: JsonValue }, place: Place, ctx: Scope) {
	const { open, main } = place;
	const run = await once(
		place,
		job.id,
		async (tx) => {
			const { scripts } = await tx.doc(RunsDoc);
			const conversation = (scripts[job.automation] ?? (await newConversation(tx, main))) as ConversationId;
			scripts[job.automation] = conversation;
			const entry = await tx.appendEntry(AssistantEntry, conversation, {
				model: [
					{
						role: "assistant",
						content: [{ type: "toolCall", id: job.id, name: tool, arguments: args }],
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
				{ kind: "model", assistant: entry.id, callId: job.id },
				{ ownership: { kind: "conversation" }, conversationId: conversation, background: false },
			);
			return { conversation, task };
		},
		ctx,
	);
	open.durable.resume();
	const id = run.conversation as ConversationId;
	const { state } = await open.durable.waitForTask(run.task as TaskId<ToolTaskResult>, ctx);
	// For people to open; it is no agent anyone writes to.
	await listed(place, id, job.name, undefined, ctx).then(
		() => putAway(place, id, ctx),
		() => {},
	);
	const { outcome } = state;
	const receipt = "result" in outcome ? outcome.result : undefined;
	const message = receipt?.kind === "model" ? await messageAt(open.durable, id, receipt.entryId, ctx) : undefined;
	return {
		conversation: conversationKey(id),
		stopped: outcome.status === "aborted",
		failed: outcome.status !== "completed" || message?.isError === true,
		texts: message === undefined ? [] : textsOf(message),
	};
}

/** The harness's marks around what went wrong, off. */
const plain = (text: string) =>
	text
		.replace(/<\/?harness>\n?/g, "")
		.replace(/^\[error\] /gm, "")
		.trim();

async function shell(job: Job, command: string, place: Place, ctx: Scope): Promise<Ended> {
	const { conversation, stopped, failed, texts } = await call(job, "bash", { command }, place, ctx);
	const said = plain(texts.join("\n"));
	return { state: stopped ? "stopped" : failed ? "failed" : "done", said, conversation };
}

const RESULT = '{"automation-result":';
/** `body` with its input, answering what it returns behind a mark, after anything it printed. */
export const program = (body: string, input: unknown) =>
	`// @options: {"max_output_tokens": 20000}
const input = ${JSON.stringify(input)}; const { state, now, runs } = input;
const automationResult = await (async () => {
${body}
})();
return JSON.stringify({ "automation-result": automationResult ?? null });`;

/** A script's output taken apart: the line with its result, and what it printed, without the harness's own marks. */
export function printed(output: string): { readonly line: string | undefined; readonly said: string } {
	const lines = output.split("\n");
	const at = lines.findLastIndex((each) => each.startsWith(RESULT));
	const said = lines.filter((each, n) => n !== at && !/^(<\/?console_output>|==> text \d+\/\d+ <==)$/.test(each));
	return { line: at < 0 ? undefined : lines[at], said: said.join("\n").trim() };
}

async function code(job: Job, body: string, place: Place, ctx: Scope): Promise<Ended> {
	const args = { code: program(body, job.input) };
	const { conversation, stopped, failed: threw, texts } = await call(job, CODEMODE_TOOL_NAME, args, place, ctx);
	// The first text says how long it took.
	const output = plain(texts.slice(texts.length > 1 ? 1 : 0).join("\n"));
	if (stopped) return { state: "stopped", said: output, conversation };
	if (threw) return failed(output, conversation);
	const { line, said } = printed(output);
	let value: JsonValue = null;
	try {
		// None: a script that ended itself with `exit()` returned nothing.
		if (line !== undefined) value = JSON.parse(line)["automation-result"];
		else if (/tokens truncated/.test(output))
			return failed("The code printed too much to find what it returned.", conversation);
	} catch {
		return failed("What the code returned is too long.", conversation);
	}
	const result = resultOf(value);
	return typeof result === "string" ? failed(result, conversation) : { state: "done", said, conversation, result };
}
