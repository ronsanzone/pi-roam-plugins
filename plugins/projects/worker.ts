// The coordinator session's tools. Every session of the project sees them; the server takes them from the coordinator
// session alone.
import {
	arr,
	bool,
	defineFacet,
	idOf,
	int,
	invalid,
	type JsonObject,
	nullable,
	obj,
	oneOf,
	opt,
	Question,
	type RequestId,
	SessionId,
	SessionRequestWrites,
	sessionOf,
	str,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type SessionObjects,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatorKind, Goal, GoalToolArgs, News, OfferArgs, REPORT_MAX, StartArgs } from "./contract.ts";
import { stateText } from "./rules.ts";

type Scope = Parameters<Parameters<typeof chord>[0]>[0];

/** The project's coordinator, opened as this session's agents. */
async function opened<const T extends "read" | "run">(here: SessionObjects["here"], tick: T, ctx: Scope) {
	const { workspace } = await until(here.info, () => true, ctx);
	const things = await ctx.get(ThingsList, { workspace, kind: CoordinatorKind.name, from: "" });
	const { rows } = await until(things.list, () => true, ctx);
	const row = rows.findLast((each) => !each.hidden);
	const id = row && idOf(CoordinatorKind, row);
	if (id === undefined) throw invalid("args", "this session's project has no coordinator");
	return getThingWith(CoordinatorKind, id, tick, ctx);
}

const WORKER = "`session` from start or list";

export default defineFacet((_host, self) => {
	// The coordinator sees its goals and workers at every request: what it decides from never depends on what it
	// remembers, nor on a call it might not make. Durable sends the section again only when its text changed.
	thingHarness(self, CoordinatorKind, (things, { here }) => ({
		prompt: [
			{
				key: "project_state",
				render: () => {
					const held = things.at(-1)?.ref;
					const plan = held && withTicks(held, "read")?.plan.value;
					const session = here.info.value?.workspace;
					if (plan === undefined || plan.coordinator === null || session !== (plan.coordinator as string))
						return undefined;
					return stateText(plan);
				},
			},
		],
	}));
	thingTools(self, CoordinatorKind, {
		description: "The project's goals and workers, for its coordinator session; note, for its workers.",
		tools: ({ here }) => [
			defineTool({
				name: "goal",
				description:
					"Makes goal `id` (a short key you pick, such as `themes`), or changes the fields given. A new one needs `title` " +
					"(how things are once it is reached) and `done` (what done means). `state`: active, waiting (needs `ask`, your " +
					"question with your recommendation, and `choices` when the answer is one of a few: the person gets it as a " +
					"question card here and in their Inbox, and the answer comes to you as a message; don't ask it another way), " +
					"done (needs `result`, one sentence) or dropped. `next`: your next step, given back to you when you wake.",
				parameters: GoalToolArgs,
				structuredOutputSchema: obj({}),
				// What its card shows of it after the script settled.
				subject: kept,
				execute: async ({ choices, ...args }, _api, context) => {
					const before = await chord(async (ctx) => {
						const project = await opened(here, "run", ctx);
						const { goals } = await until(project.plan, () => true, ctx);
						await project.saveGoal(args, ctx);
						return goals.find(({ id }) => id === args.id);
					}, context);
					const asks = args.state === "waiting" || (args.ask !== undefined && before?.state === "waiting");
					if (before !== undefined && before.request !== "" && (asks || (args.state ?? "waiting") !== "waiting")) {
						// Asked anew, or no question any more: the card of before goes.
						await chord(async (ctx) => {
							const { workspace } = await until(here.info, () => true, ctx);
							await (await ctx.get(SessionRequestWrites, { session: sessionOf(workspace) })).withdraw(
								{ request: before.request as RequestId },
								ctx,
							);
						}, context).catch(() => {});
					}
					const question = args.ask ?? before?.ask ?? "";
					if (asks && question !== "") {
						const input = { question, ...(choices === undefined ? {} : { choices }) };
						const { request } = await raiseAsAgents(Question, { input, why: "" }, context);
						await chord(
							async (ctx) => (await opened(here, "run", ctx)).saveGoal({ id: args.id, request }, ctx),
							context,
						);
					}
					const change =
						before === undefined
							? "made"
							: args.state === "done"
								? "done"
								: args.state === "dropped"
									? "dropped"
									: "updated";
					return { ...answered({}), details: { goal: args.id, change } };
				},
			}),
			defineTool({
				name: "start",
				description:
					"Starts a worker: a session of its own in this project. `brief`: everything it needs, since it sees nothing " +
					"of your chat. `goal`: the id of the goal it works on. `folder`: the full path it works in (the project's when " +
					"left out). `model`: another than the project's. Answers at once; you are woken with its report, so end your " +
					"turn. For more of what an idle worker knows, use tell. Refused at the limit of workers.",
				parameters: StartArgs,
				structuredOutputSchema: obj({ session: SessionId }),
				subject: kept,
				execute: async (args, api, context) => {
					const started = await chord(
						async (ctx) => (await opened(here, "run", ctx)).begin({ ...args, call: callOf(api, args) }, ctx),
						context,
					);
					return { ...answered(started), details: { session: started.session } };
				},
			}),
			defineTool({
				name: "tell",
				description: `Sends a worker a message (${WORKER}), also one that finished: it goes on with all it knows. One at work reads it at its next step, so send a change of plan at once. You are woken with its answer.`,
				parameters: obj({ session: SessionId, message: str({ min: 1, max: 40_000 }) }),
				structuredOutputSchema: obj({}),
				execute: async (args, api, context) => {
					await chord(
						async (ctx) => (await opened(here, "run", ctx)).tell({ ...args, call: callOf(api, args) }, ctx),
						context,
					);
					return answered({});
				},
			}),
			defineTool({
				name: "offer",
				description:
					"Offers the person up to three pieces of work to start with one press (`title` as they would say it, `why` in " +
					"a sentence), in place of what you offered before; none takes them away. A press comes to you as their message.",
				parameters: obj({ offers: OfferArgs }),
				structuredOutputSchema: obj({}),
				subject: kept,
				execute: async (args, _api, context) => {
					const { ids } = await chord(async (ctx) => (await opened(here, "run", ctx)).offer(args, ctx), context);
					return { ...answered({}), details: { offers: ids } };
				},
			}),
			defineTool({
				name: "note",
				description: "For a worker: says in a few plain words what you do now, for the person to see.",
				parameters: obj({ text: str({ min: 1, max: 160 }) }),
				structuredOutputSchema: obj({}),
				replay: "safe",
				execute: async (args, _api, context) => {
					await chord(async (ctx) => (await opened(here, "run", ctx)).note(args, ctx), context);
					return answered({});
				},
			}),
			defineTool({
				name: "list",
				description:
					"Lists your goals and workers whole: each worker's goal, whether it is at work, its note and last news, and " +
					"`away` when its session was archived or deleted (nothing reaches it then).",
				parameters: obj({}),
				structuredOutputSchema: obj({
					limit: int(),
					goals: arr(Goal),
					workers: arr(
						obj({
							session: SessionId,
							name: str(),
							goal: nullable(str()),
							working: bool(),
							note: str(),
							last: nullable(News),
							away: nullable(oneOf("archived", "deleted")),
						}),
					),
				}),
				replay: "safe",
				execute: async (_args, _api, context) => {
					const plan = await chord(
						async (ctx) => until((await opened(here, "read", ctx)).plan, () => true, ctx),
						context,
					);
					return answered({
						limit: plan.limit,
						goals: plan.goals,
						workers: plan.workers.map(({ session, name, goal, awaiting, note, last, away }) => ({
							session,
							name,
							goal,
							working: awaiting,
							note,
							last,
							away,
						})),
					});
				},
			}),
			defineTool({
				name: "report",
				description:
					`Reads a worker's newest answer whole, and whether it is at work now (${WORKER}). \`last\`: that many of its ` +
					`newest answers instead, oldest first, when it gave several since you last heard (up to ${REPORT_MAX}, as far ` +
					"back as its newest 100 entries reach).",
				parameters: obj({ session: SessionId, last: opt(int({ min: 1, max: REPORT_MAX })) }),
				structuredOutputSchema: obj({ state: oneOf("idle", "working"), text: str() }),
				replay: "safe",
				execute: async (args, _api, context) =>
					answered(await chord(async (ctx) => (await opened(here, "run", ctx)).report(args, ctx), context)),
			}),
			defineTool({
				name: "stop",
				description: `Stops what a worker is doing (${WORKER}). It keeps its conversation: tell goes on with it.`,
				parameters: obj({ session: SessionId }),
				structuredOutputSchema: obj({ stopped: bool() }),
				execute: async (args, _api, context) =>
					answered(await chord(async (ctx) => (await opened(here, "run", ctx)).stop(args, ctx), context)),
			}),
		],
	});
});

/** A call's details kept as its subject: what its card shows, once a settled script keeps no details. */
function kept(_args: object, outcome: { readonly details?: unknown } | undefined): JsonObject {
	const details = outcome?.details;
	return details !== null && typeof details === "object" && !Array.isArray(details) ? (details as JsonObject) : {};
}

/** What makes a call once-only: its task's id, and its arguments, as a script's calls may share the task. */
function callOf(api: { readonly taskId: unknown }, args: unknown): string {
	return `${String(api.taskId)}:${JSON.stringify(args)}`;
}
