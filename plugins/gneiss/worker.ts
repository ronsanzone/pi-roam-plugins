import { gunzipSync } from "node:zlib";
import {
	agentTool,
	arr,
	contribute,
	defineFacet,
	int,
	invalid,
	type JsonObject,
	type JsonValue,
	method,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	unknown,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type LocationInput,
} from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	admitBySessionAccess,
	type ConversationId,
	chord,
	defineDoc,
	defineExtension,
	defineTask,
	parseStreamingJson,
	recordUsage,
	type TaskId,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	Shows,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Drawings, Reviews, SWITCHES, ToolsKind } from "./contract.ts";
import { placeOf } from "./place.ts";
import { gneissPlugin } from "./plugin.ts";
import { type Ask, hold, type PassInput, PassTask, prepare, Read } from "./readers.ts";
import type { Model, Pass } from "./src/model/findings.ts";
import type { Drawing } from "./src/ui/host.ts";

/** Which task each reading is, to stop it. */
const Passes = defineDoc<{ tasks: Record<string, number> }>({
	kind: gneissPlugin.id("passes"),
	version: 1,
	scope: "session",
	initial: () => ({ tasks: {} }),
	checkpointWhen: () => true,
});
/**
 * A worker has only the models that a conversation of its session is set to. One that reads and is no conversation's own
 * gets an empty one, put away: it says nothing there and nobody talks to it.
 */
const Seats = defineDoc<{ of: Record<string, number> }>({
	kind: gneissPlugin.id("seats"),
	version: 1,
	scope: "session",
	initial: () => ({ of: {} }),
	checkpointWhen: () => true,
});
const Anchor = defineTask<null, { phase: "done" }, null>({
	name: gneissPlugin.id("anchor"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** The drawing this session has under way or did last. */
const Now = gneissPlugin.local("now", {
	version: 1,
	params: {},
	members: { drawing: unknown(), put: method(unknown()) },
});

type Input = { session: string; at: Static<typeof LocationInput>; id: string; provider: string; model: string };

/** The model's part: a task of the session's harness, whose `models` are the session's own. */
const Draw = defineTask<Input, { phase: "ask" }, null>({
	name: gneissPlugin.id("draw"),
	version: 1,
	initial: () => ({ phase: "ask" }),
	phases: {
		ask: async (task, runtime, context) => {
			const { session, at, id, provider, model: name } = task.input;
			const put = (drawing: Drawing) =>
				chord(async (ctx) => (await ctx.get(Now, {})).put(drawing as unknown as JsonValue, ctx), context);
			const engine = <T>(name: "describe" | "keepAtlas", args: unknown[]) =>
				chord(async (ctx) => {
					const packed = await (await ctx.get(Reviews, { session: session as never })).engine(
						{ at, name, args: JSON.stringify(args) },
						ctx,
					);
					const answer = JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString());
					if (answer.error !== undefined) throw new Error(answer.error);
					return answer.ok as T;
				}, context);
			try {
				const model = runtime.models.getModel(provider, name);
				if (model === undefined) throw new Error(`This session's model, ${name}, is not there.`);
				const brief = await engine<{ system: string; schema: object; content: string }>("describe", [id]);
				const stream = runtime.models.streamSimple(
					model,
					{
						systemPrompt: `${brief.system}\n\nAnswer with one call of draw_map and no other text.`,
						messages: [{ role: "user", content: brief.content, timestamp: Date.now() }],
						tools: [{ name: "draw_map", description: "Draws the map.", parameters: brief.schema as never }],
					},
					{ signal: runtime.signal },
				);
				let json = "";
				let shown = 0;
				for await (const event of stream) {
					if (event.type !== "toolcall_delta") continue;
					json += event.delta;
					if (Date.now() - shown < 400) continue;
					shown = Date.now();
					await put({ id, state: "drawing", drawn: parseStreamingJson(json) });
				}
				const answer = await stream.result();
				// What it cost counts, whatever it drew.
				await runtime.commit(async (tx) => {
					await recordUsage(tx, runtime.conversationId, "models", `${provider}/${name}`, answer.usage);
					return undefined;
				}, context);
				const call = answer.content.find((c) => c.type === "toolCall");
				if (call === undefined) throw new Error(answer.errorMessage ?? "The model answered without a map.");
				await engine("keepAtlas", [id, call.arguments]);
				await put({ id, state: "done", drawn: call.arguments });
			} catch (error) {
				await put({ id, state: "failed", why: (error as Error).message });
			}
			await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

export default defineFacet((host, self) => {
	host.serve(Now, (_params, self) => {
		const drawing = self.writable<JsonValue>(null);
		return {
			drawing: self.derive([drawing], ([now]) => now),
			put: async (value) => {
				drawing.set(value as JsonValue);
				return null;
			},
		};
	});
	self.contribute(HarnessPlugins, [
		defineExtension({ name: gneissPlugin.id("tasks"), tasks: [Draw, Read, PassTask, Anchor] }),
	]);
	host.serve(
		Drawings,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const now = self.get(Now, {});
			type Scope = Parameters<Parameters<typeof chord>[0]>[0];
			/** The session as it is set up: its harness, its main conversation and that one's model. */
			const opened = async (ctx: Scope) => {
				const open = (await until(harness, (h) => h !== undefined, ctx))!;
				const set = await until(settings, (s) => s?.known === true, ctx);
				if (set?.known !== true) throw invalid("args", "gneiss: no session settings");
				const chosen = set.conversations.get(set.main)?.model ?? set.model;
				if (chosen === null)
					throw invalid("args", "gneiss: this session has no model yet. Choose one in the chat.");
				await open.ready(ctx);
				return { open, set, chosen };
			};
			const prepared = async (asked: Ask, ctx: Scope) => {
				const { open, set, chosen } = await opened(ctx);
				const info = await until(open.objects!.here.info, () => true, ctx);
				const offered = await ctx.get(SessionModels, { workspace: info.workspace, agents: "own" });
				const models = (await withTicks(offered, "worker")!.list({}, ctx)).flatMap(({ provider, models }) =>
					models.map((m) => ({ provider, ...m })),
				);
				return { open, set, ...(await prepare(session, asked, chosen, models, ctx)) };
			};
			/** Has the worker hold a model that no conversation here is set to. */
			const seat = async (
				{ provider, model, name }: Model,
				open: OpenHarness,
				main: ConversationKey,
				ctx: Scope,
			) => {
				const now = () => settings.value as Extract<NonNullable<typeof settings.value>, { known: true }>;
				const is = (m: { provider: string; model: string } | null | undefined) =>
					m?.provider === provider && m.model === model;
				if (is(now().model) || [...now().conversations.values()].some((c) => is(c.model))) return;
				const id = await open.durable.commit(async (tx) => {
					const { of } = await tx.doc(Seats);
					const key = `${provider}/${model}`;
					if (of[key] !== undefined) return of[key] as ConversationId;
					const at = { ownership: { kind: "conversation" }, conversationId: conversationId(main) } as const;
					const anchor = await tx.createTask(Anchor, null, { ...at, background: true });
					const made = (await tx.createConversation({ ownership: { kind: "task", taskId: anchor } })).id;
					of[key] = made as number;
					return made;
				}, ctx);
				const agent = open.objects?.agent;
				const spawn = agent && withTicks(agent, "spawn");
				if (!spawn) throw new Error(`This session's agents may not use a second model, so ${name} can't read.`);
				const conversation = conversationKey(id);
				const choice = { provider, model, thinking: "medium" } as never;
				const add = (as: string) => spawn.addAgent({ conversation, name: as, model: choice, tools: [] }, ctx);
				if (now().conversations.get(conversation)?.name === undefined)
					await add(`Reader, ${name}`).catch((error) => {
						if (!/name/i.test(String(error))) throw error;
						return add(`Reader, ${name} ${conversation}`);
					});
				await until(settings, () => is(now().conversations.get(conversation)?.model), ctx);
				await withTicks(agent, "archive")?.archiveAgent({ conversation, archived: true }, ctx);
			};
			return {
				now: () => now.drawing,
				offer: async (asked, ctx) => (await prepared(asked as Ask, ctx)).offer as never,
				readBy: async ({ pass: id, ...asked }, ctx) => {
					const { open, set, offer, place, scope, faults, effects, most } = await prepared(asked as Ask, ctx);
					const { first, plan, wants } = offer;
					let { second, alone } = offer;
					await seat(first!, open, set.main, ctx);
					if (second)
						await seat(second, open, set.main, ctx).catch((error: Error) => {
							alone = error.message;
							second = undefined;
						});
					const reviews = await ctx.get(Reviews, { session });
					const { code } = await hold(session, asked.at, asked.id, id, ctx);
					const at = Date.now();
					const pass: Pass = {
						...{ id, kind: asked.kind, at, session, code, scope, first: first!, readers: [], state: "reading" },
						...(second ? { second } : {}),
						...(alone ? { alone } : {}),
						read: wants === "effects" || asked.kind === "check" ? [] : faults.slices.flat(),
						...(wants === "faults" || asked.kind === "check" ? {} : { wide: effects.slices.flat() }),
						...{
							touched: at,
							wants,
							left: plan.left,
							unseen: [],
						},
					};
					const { refused } = await reviews.passBegins({ at: asked.at, place, pass: pass as never }, ctx);
					if (refused !== undefined) throw invalid("args", `gneiss: ${refused}`);
					await open.durable.commit(async (tx) => {
						const { tasks } = await tx.doc(Passes);
						if (tasks[id] !== undefined) return;
						const input: PassInput = {
							...{ session, at: asked.at, id: asked.id, place, pass: id, kind: asked.kind, first: first!, most },
							...(second ? { second } : {}),
							...{ ...faults, wants, wide: effects },
						};
						tasks[id] = (await tx.createTask(PassTask, input, {
							ownership: { kind: "conversation" },
							conversationId: conversationId(set.main),
							background: true,
						})) as number;
					}, ctx);
					return null;
				},
				stopReading: async ({ pass }, ctx) => {
					const { open } = await opened(ctx);
					const task = (await open.durable.snapshot(Passes, ctx))?.tasks[pass];
					if (task !== undefined) await open.durable.abortTask(task as TaskId, ctx);
					return null;
				},
				draw: async ({ at, id }, ctx) => {
					const { open, set, chosen } = await opened(ctx);
					await now.put({ id, state: "drawing" }, ctx);
					await open.durable.commit(
						(tx) =>
							tx.createTask(
								Draw,
								{ session, at, id, provider: chosen.provider, model: chosen.model },
								{
									ownership: { kind: "conversation" },
									conversationId: conversationId(set.main),
									background: true,
								},
							),
						ctx,
					);
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(Drawings) },
	);
	switchesTools(self, ToolsKind, {
		description:
			"The map of a change that people review beside the chat: answer their notes in place, show them a part or a function, and say when a change they want to review is ready.",
		names: SWITCHES,
		seed: "Map tools",
	});
	contribute(host, gneissPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		switchedTools(self, ToolsKind, [
			defineTool({
				name: agentTool(ToolsKind.name, "reply"),
				description:
					"Answers note `note` of a <map-note> you were sent, or of a <map-review> of somebody else's pull request. `text` is Markdown the person reads in the note.",
				parameters: obj({ place: opt(str()), note: str(), text: str() }),
				structuredOutputSchema: obj({}),
				execute: async (args, api, context) => {
					const at = await harness.value?.location(conversationKey(api.conversationId), context);
					if (at === undefined) throw invalid("args", "gneiss: this conversation works in no folder");
					await chord(async (ctx) => (await ctx.get(Reviews, { session })).reply({ at, ...args }, ctx), context);
					return answered({});
				},
			}),
			defineTool({
				name: agentTool(ToolsKind.name, "ready"),
				description:
					"Says that a change can be reviewed. The first time only when the person told you to ask for a review, in the chat or in instructions; `change` is what to read: nothing for this folder's branch, a commit or `a..b`; `summary` what it does and where to look, `title` a few words. After a <map-review> that asks for changes: `review` from it, and in `notes` every note of it with what became of it: `did`, `text` (Markdown, short, the person reads it in the note) and `at`, where you edited (`path:12-20`). Any agent of the session may call it, also one that works in a worktree, once the work is where the review looks. It answers what git does not bear out and which notes you left out. Then end your turn: feedback comes as a message, and nothing waits for it.",
				parameters: obj({
					review: opt(str({ max: 40 })),
					change: opt(str({ max: 120 })),
					title: opt(str({ max: 100 })),
					summary: str({ min: 1, max: 4000 }),
					notes: opt(
						arr(
							obj({
								note: str({ max: 60 }),
								did: oneOf("fixed", "answered", "not_done"),
								text: str({ min: 1, max: 8000 }),
								at: opt(arr(str({ max: 400 }))),
							}),
						),
					),
				}),
				structuredOutputSchema: obj({
					review: str(),
					round: int(),
					sees: str(),
					missing: arr(str()),
					doubts: arr(str()),
					next: str(),
				}),
				// Its card in the chat leads to the review, also from inside a script.
				subject: (_args, outcome) => (outcome?.details ?? {}) as JsonObject,
				execute: async ({ notes = [], ...args }, api, context) => {
					const conversation = conversationKey(api.conversationId);
					const at = await harness.value?.location(conversation, context);
					if (at === undefined) throw invalid("args", "gneiss: this conversation works in no folder");
					const given = { ...args, notes: notes.map((n) => ({ ...n, at: n.at ?? [] })) };
					const said = await chord(
						async (ctx) => (await ctx.get(Reviews, { session })).ready({ at, conversation, ...given }, ctx),
						context,
					);
					return { ...answered(said as never), details: { review: said.review, round: said.round } };
				},
			}),
			defineTool({
				name: agentTool(ToolsKind.name, "tour"),
				description:
					"Hands in the tour of review `review`, asked for from the map: `tour`, an object of the shape you were sent. Answers `wrong`, what does not hold; then hand in `places` alone, those put right. Empty when it is kept and people can take it.",
				parameters: obj({ review: str(), tour: opt(unknown()), places: opt(unknown()) }),
				structuredOutputSchema: obj({ wrong: arr(str()) }),
				execute: async ({ review, tour, places }, api, context) => {
					const at = await harness.value?.location(conversationKey(api.conversationId), context);
					if (at === undefined) throw invalid("args", "gneiss: this conversation works in no folder");
					if ((tour === undefined) === (places === undefined))
						throw invalid("args", "gneiss: hand in `tour`, or `places` alone");
					const given = (tour === undefined ? { places } : { tour }) as never;
					return answered({
						wrong: await chord(
							async (ctx) => (await ctx.get(Reviews, { session })).handInTour({ at, id: review, given }, ctx),
							context,
						),
					});
				},
			}),
			defineTool({
				name: agentTool(ToolsKind.name, "explain"),
				description:
					"Hands in the explainer of review `review`, asked for from the map: `film` is its script, an object of the shape you were sent. Answers `wrong`, what does not hold; empty when it is kept and people can watch it.",
				parameters: obj({ review: str(), film: unknown() }),
				structuredOutputSchema: obj({ wrong: arr(str()) }),
				execute: async ({ review, film }, api, context) => {
					const at = await harness.value?.location(conversationKey(api.conversationId), context);
					if (at === undefined) throw invalid("args", "gneiss: this conversation works in no folder");
					return answered({
						wrong: await chord(
							async (ctx) => (await ctx.get(Reviews, { session })).keepFilm({ at, id: review, film }, ctx),
							context,
						),
					});
				},
			}),
			defineTool({
				name: agentTool(ToolsKind.name, "show"),
				description:
					"Opens the map beside the conversation: `at` a symbol (`path#name`), a changed file's path or a part's id; `review` another change than the uncommitted work: a commit, `a..b` or a pull request's address.",
				parameters: obj({ at: opt(str({ max: 150 })), review: opt(str({ max: 120 })) }),
				structuredOutputSchema: obj({}),
				replay: "safe",
				execute: async ({ at, review }, _api, context) => {
					const value = placeOf(review ?? "", at);
					await chord(
						async (ctx) => (await ctx.get(Shows, {})).showPart({ part: gneissPlugin.id("map"), value }, ctx),
						context,
					);
					return answered({});
				},
			}),
		]);
	});
});
