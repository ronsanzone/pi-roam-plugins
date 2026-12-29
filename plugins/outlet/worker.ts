// The outlet on a session's worker: the app's tools while it is connected (through the session's outlet thing), and a
// model call without the agent for `complete` (a Durable task, its deltas sent to the server as they come).
import { Buffer } from "node:buffer";
import {
	type Context,
	defineFacet,
	forbidden,
	type JsonValue,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	admitBySessionAccess,
	chord,
	defineExtension,
	defineTask,
	type TaskId,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	type DirectTool,
	type HarnessPart,
	HarnessPlugins,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type AppAnswer, type CompleteInput, OutletEvents, OutletKind, OutletSession } from "./contract.ts";
import { outletPlugin } from "./plugin.ts";

/** What the complete task runs with: the server's call and the model chosen for it. */
type CompleteTaskInput = {
	readonly session: SessionId;
	readonly id: string;
	readonly system: string;
	readonly content: string;
	readonly tool?: { readonly name: string; readonly description: string; readonly parameters: JsonValue };
	readonly model: { readonly provider: string; readonly model: string; readonly thinking: ThinkingLevel };
};

/** Sends one event of complete `id` to the server; the socket gone or the server reloading is no failure here. */
async function emit(
	session: SessionId,
	event: "delta" | "done" | "failed",
	args: unknown,
	context: Context,
): Promise<void> {
	try {
		await chord(async (ctx) => {
			const events = await ctx.get(OutletEvents, { session });
			const send = events[event] as (value: unknown, context: Context) => Promise<null>;
			await send(args, ctx);
		}, context);
	} catch {
		// The call's socket or the server went away: nothing to tell.
	}
}

/** One model call in the session's worker: a Durable task of the harness's, with the session's own models. */
const Complete = defineTask<CompleteTaskInput, { phase: "run" }, null>({
	name: outletPlugin.id("complete"),
	version: 1,
	initial: () => ({ phase: "run" }),
	phases: {
		run: async (task, runtime, context) => {
			const input = task.input;
			try {
				const model = runtime.models.getModel(input.model.provider as never, input.model.model);
				if (model === undefined) {
					throw new Error(`Model ${input.model.model} of ${input.model.provider} is not there.`);
				}
				const instruction = input.tool
					? `Answer by calling the tool \`${input.tool.name}\` with its arguments, and with no other text.`
					: "";
				const system =
					instruction === ""
						? input.system
						: `${input.system}${input.system.trim() === "" ? "" : "\n\n"}${instruction}`;
				const parameters =
					typeof input.tool?.parameters === "object" &&
					input.tool.parameters !== null &&
					!Array.isArray(input.tool.parameters)
						? (input.tool.parameters as object)
						: ({ type: "object", properties: {} } as object);
				const tools = input.tool
					? [{ name: input.tool.name, description: input.tool.description, parameters: parameters as never }]
					: undefined;
				const stream = runtime.models.streamSimple(
					model,
					{
						systemPrompt: system,
						messages: [{ role: "user", content: input.content, timestamp: Date.now() }],
						...(tools === undefined ? {} : { tools }),
					},
					{
						signal: runtime.signal,
						...(input.model.thinking === "off" ? {} : { reasoning: input.model.thinking as never }),
					},
				);
				for await (const event of stream) {
					if (runtime.signal.aborted) return;
					if (event.type === "text_delta") {
						await emit(input.session, "delta", { id: input.id, kind: "text", text: event.delta }, context);
					} else if (event.type === "thinking_delta") {
						await emit(input.session, "delta", { id: input.id, kind: "thinking", text: event.delta }, context);
					} else if (event.type === "toolcall_delta") {
						await emit(input.session, "delta", { id: input.id, kind: "args", text: event.delta }, context);
					}
				}
				if (runtime.signal.aborted) return;
				const answer = await stream.result();
				const cost = answer.usage?.cost?.total;
				const priced = typeof cost === "number" && Number.isFinite(cost) ? { cost } : {};
				if (answer.stopReason === "aborted" || answer.stopReason === "error") {
					const why =
						answer.stopReason === "aborted" ? "stopped" : (answer.errorMessage ?? "The model request failed.");
					await emit(input.session, "failed", { id: input.id, why }, context);
					await runtime.commit(
						() => ({ status: "terminal", outcome: { status: "completed", result: null } }),
						context,
					);
					return;
				}
				const text = answer.content
					.filter((part) => part.type === "text")
					.map((part) => (part.type === "text" ? part.text : ""))
					.join("");
				if (input.tool !== undefined) {
					const call = answer.content.find((part) => part.type === "toolCall");
					if (call === undefined || call.type !== "toolCall") {
						await emit(
							input.session,
							"failed",
							{ id: input.id, why: `The model answered with text instead of calling ${input.tool.name}.` },
							context,
						);
					} else if (call.name !== input.tool.name) {
						await emit(
							input.session,
							"failed",
							{ id: input.id, why: `The model called ${call.name} instead of ${input.tool.name}.` },
							context,
						);
					} else if (call.argumentsError !== undefined) {
						await emit(input.session, "failed", { id: input.id, why: call.argumentsError }, context);
					} else {
						await emit(
							input.session,
							"done",
							{ id: input.id, ...(text === "" ? {} : { text }), args: call.arguments, ...priced },
							context,
						);
					}
				} else {
					await emit(input.session, "done", { id: input.id, text, ...priced }, context);
				}
				await runtime.commit(
					() => ({ status: "terminal", outcome: { status: "completed", result: null } }),
					context,
				);
			} catch (error) {
				if (!runtime.signal.aborted) {
					await emit(
						input.session,
						"failed",
						{ id: input.id, why: error instanceof Error ? error.message : String(error) },
						context,
					);
					await runtime.commit(
						() => ({ status: "terminal", outcome: { status: "completed", result: null } }),
						context,
					);
				}
			}
		},
	},
	abort: async (task, runtime, context) => {
		await emit(task.input.session, "failed", { id: task.input.id, why: "stopped" }, context);
		await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context);
	},
});

/** The most an app's answer may give the agent, in bytes; longer answers are cut with a note. */
const MAX_ANSWER_BYTES = 100 * 1024;
const CUT_NOTE = "\n\n[answer cut at 100 KB]";

/** What the agent gets for an app's answer: its string, compact JSON for anything else, "done" for nothing given. */
function answerText(answer: AppAnswer): string {
	if (answer.ok === undefined) return "done";
	const text = typeof answer.ok === "string" ? answer.ok : (JSON.stringify(answer.ok) ?? "null");
	const bytes = Buffer.from(text, "utf8");
	if (bytes.length <= MAX_ANSWER_BYTES) return text;
	const budget = MAX_ANSWER_BYTES - Buffer.byteLength(CUT_NOTE, "utf8");
	let end = budget;
	while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end--;
	return `${bytes.subarray(0, end).toString("utf8")}${CUT_NOTE}`;
}

/** A tool's name as a code-mode identifier: Pi's tool names must be identifiers scripts can call as they are. */
function toolNameOf(name: string): string {
	let identifier = name.replace(/[^A-Za-z0-9_$]/g, "_");
	if (!/^[A-Za-z_$]/.test(identifier)) identifier = `_${identifier}`;
	return identifier === "" ? "_" : identifier;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Waits until a held thing's reference leaves loading (its end ends the wait, with the context's abort reason). */
async function settled(state: unknown, context: Context): Promise<void> {
	try {
		await until(state as never, (now: { kind?: string }) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}

export default defineFacet((host, self) => {
	const tasks = new Map<string, TaskId>();
	self.contribute(HarnessPlugins, [defineExtension({ name: outletPlugin.id("tasks"), tasks: [Complete] })]);
	host.serve(
		OutletSession,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				complete: async (input: CompleteInput, ctx: Context) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					const set = await until(
						settings,
						(value) => value !== undefined && value !== null && value.known === true,
						ctx,
					);
					if (set === undefined || set === null || set.known !== true) {
						throw new Error("This session has ended.");
					}
					const current = set.conversations.get(set.main)?.model ?? set.model;
					const base =
						input.model === undefined ? current : { provider: input.model.provider, model: input.model.model };
					if (base === null) throw new Error("This session has no model yet. Choose one in Roam.");
					const thinking = (input.thinking ?? current?.thinking ?? "off") as ThinkingLevel;
					const taskInput: CompleteTaskInput = {
						session,
						id: input.id,
						system: input.system,
						content: input.content,
						...(input.tool === undefined
							? {}
							: {
									tool: {
										name: input.tool.name,
										description: input.tool.description,
										parameters: input.tool.parameters as JsonValue,
									},
								}),
						model: { provider: base.provider, model: base.model, thinking },
					};
					const made = await open.durable.commit(
						(tx) =>
							tx.createTask(Complete, taskInput, {
								ownership: { kind: "conversation" },
								conversationId: conversationId(set.main),
								background: true,
							}),
						ctx,
					);
					tasks.set(input.id, made as TaskId);
					return null;
				},
				stop: async ({ id }, ctx: Context) => {
					const taskId = tasks.get(id);
					if (taskId === undefined) return null;
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					tasks.delete(id);
					await open.durable.abortTask(taskId, ctx);
					return null;
				},
				model: async (
					{
						provider,
						model,
						thinking,
						anywhere,
					}: { provider: string; model: string; thinking: ThinkingLevel; anywhere?: boolean },
					ctx: Context,
				) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const matches = (
						choice: { provider: string; model: string; thinking: ThinkingLevel } | null | undefined,
					) =>
						choice !== null &&
						choice !== undefined &&
						choice.provider === provider &&
						choice.model === model &&
						choice.thinking === thinking;
					await until(
						settings,
						(value) => {
							if (value === undefined || value === null || value.known !== true) return false;
							if (matches(value.conversations.get(value.main)?.model ?? value.model)) return true;
							if (anywhere !== true) return false;
							if (matches(value.model)) return true;
							for (const choice of value.conversations.values()) if (matches(choice.model)) return true;
							return false;
						},
						ctx,
					);
					await open.ready(ctx);
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(OutletSession) },
	);
	thingHarness(self, OutletKind, (things) => {
		const held = things.at(-1);
		if (held === undefined || !held.granted.has("use")) return {};
		const use = withTicks(held.ref, "use");
		if (use === undefined) return {};
		const connected = use.connected.value;
		const tools = connected ? use.tools.value : [];
		const built: DirectTool[] = tools.map((spec) => ({
			name: toolNameOf(spec.name),
			description: spec.description || `The ${use.app.value} app's ${spec.name} tool.`,
			parameters: (isObject(spec.parameters) ? spec.parameters : { type: "object", properties: {} }) as never,
			outputLimits: { maxBytes: MAX_ANSWER_BYTES, maxLines: 200_000 },
			direct: true,
			execute: async (args, _api, context) => {
				if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
				const now = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
				if (now === undefined) throw forbidden("outlet: the app's tools are no longer given here");
				if (!now.connected.value) {
					throw new Error(`No app is connected to this session, so ${spec.name} cannot run.`);
				}
				if (!now.tools.value.some((tool) => tool.name === spec.name)) {
					throw new Error(`The app no longer offers ${spec.name}.`);
				}
				const result = await now.call({ tool: spec.name, args: args as JsonValue }, context);
				if (result.error !== undefined) throw new Error(result.error);
				return { output: [{ type: "text", text: answerText(result) }] };
			},
		}));
		const again: NonNullable<HarnessPart["again"]> = againAll(
			againWhen([use.app], (value) => value),
			againWhen([use.connected], (value) => value),
			againWhen([use.tools], (value) => value),
		);
		return { tools: built, again };
	});
});
