// The coordinator session's tools. Every session of the project sees them; the server takes them from the coordinator
// session alone.
import {
	arr,
	bool,
	defineFacet,
	idOf,
	int,
	invalid,
	nullable,
	obj,
	oneOf,
	SessionId,
	str,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type SessionObjects,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatorKind, News, StartArgs } from "./contract.ts";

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
	thingTools(self, CoordinatorKind, {
		description: "The project's workers, for its coordinator session only: start, message, read and stop them.",
		tools: ({ here }) => [
			defineTool({
				name: "start",
				description:
					"Starts a worker: a session of its own in this project. `brief`: everything it needs, since it sees nothing " +
					"of your chat. `folder`: the full path it works in (the project's when left out). `model`: another than the " +
					"project's. Answers at once; you are woken with its report, so end your turn. Refused at the limit of workers.",
				parameters: StartArgs,
				structuredOutputSchema: obj({ session: SessionId }),
				execute: async (args, api, context) =>
					answered(
						await chord(
							async (ctx) => (await opened(here, "run", ctx)).start({ ...args, call: callOf(api, args) }, ctx),
							context,
						),
					),
			}),
			defineTool({
				name: "tell",
				description: `Sends a worker a message (${WORKER}); one at work reads it after its turn. You are woken with its answer.`,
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
				name: "list",
				description: "Lists your workers: whether each has work it hasn't reported on, and its last news.",
				parameters: obj({}),
				structuredOutputSchema: obj({
					limit: int(),
					workers: arr(obj({ session: SessionId, name: str(), working: bool(), last: nullable(News) })),
				}),
				replay: "safe",
				execute: async (_args, _api, context) => {
					const board = await chord(
						async (ctx) => until((await opened(here, "read", ctx)).board, () => true, ctx),
						context,
					);
					return answered({
						limit: board.limit,
						workers: board.workers.map(({ session, name, awaiting, last }) => ({
							session,
							name,
							working: awaiting,
							last,
						})),
					});
				},
			}),
			defineTool({
				name: "report",
				description: `Reads a worker's newest answer whole, and whether it is at work now (${WORKER}).`,
				parameters: obj({ session: SessionId }),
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

/** What makes a call once-only: its task's id, and its arguments, as a script's calls may share the task. */
function callOf(api: { readonly taskId: unknown }, args: unknown): string {
	return `${String(api.taskId)}:${JSON.stringify(args)}`;
}
