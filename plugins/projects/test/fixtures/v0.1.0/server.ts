// The coordinator kind on the server: made in a project, it makes its session with the rules; that session's agents, and
// no others, start workers and write to them.
import {
	defineFacet,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import {
	makeThing,
	makeWorkspace,
	ServerRuntime,
	Things,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { COORDINATOR_RULES, RULES_NAME, workerBrief } from "./brief.ts";
import { CoordinatorKind, DEFAULT_LIMIT } from "./contract.ts";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import { Coordinators, serveStore } from "./store.ts";
import { deliver, serveWatch } from "./watch.ts";

const BY = { kind: "plugin", plugin: projectsPlugin.name, name: "Coordinator" } as const;
const EMPTY = { coordinator: null, workers: [], batch: null, newsAt: null, batchedAt: 0 };

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	serveStore(host);
	serveWatch(host);
	/** Starts run one after another, so two at once can't both take the last place. */
	let starting: Promise<unknown> = Promise.resolve();
	thingServer(host, CoordinatorKind, {
		implement: ({ thing, self, caller }) => {
			const store = self.get(Coordinators, {});
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			const boardOf = async (ctx: Parameters<typeof store.read>[1]) => {
				const found = await store.read({ thing }, ctx);
				if (found === null) throw invalid("args", "this coordinator is gone");
				if (
					found.board.coordinator === null ||
					caller.kind !== "agent" ||
					caller.session !== found.board.coordinator
				) {
					throw forbidden("Only the project's coordinator session runs workers.");
				}
				return { ...found, coordinator: found.board.coordinator };
			};
			const workerOf = async (session: SessionId, ctx: Parameters<typeof store.read>[1]) => {
				const found = await boardOf(ctx);
				const worker = found.board.workers.find((each) => each.session === session);
				if (worker === undefined) throw invalid("args", `no worker of yours is session ${session}: see list`);
				return { ...found, worker };
			};
			return {
				board: () => self.derive([row], ([{ rows }]) => rows[0]?.board ?? { ...EMPTY, limit: DEFAULT_LIMIT }),
				start: ({ name, brief, folder, model, call }, ctx) => {
					const begin = async () => {
						const { board, workspace, coordinator } = await boardOf(ctx);
						const known = board.workers.find((worker) => worker.call === call);
						if (known !== undefined) return { session: known.session };
						if (board.workers.filter((worker) => worker.awaiting).length >= board.limit) {
							throw invalid(
								"args",
								`${board.limit} workers are at work, the limit: start this once news of a finished one comes`,
								{
									message: messages.message("limitReached", String(board.limit)),
								},
							);
						}
						const session = await runtime.value.host.root(async (root) => {
							const things = await root.get(Things, {});
							const input = {
								...(model === undefined ? {} : { model }),
								...(folder === undefined
									? {}
									: {
											location: {
												kind: "folder" as const,
												location: { machine: await machineOf(workspace, root), folder },
											},
										}),
							};
							const made = await makeWorkspace(
								things,
								SessionWorkspace,
								{ workspace, name, input, by: BY },
								root,
							);
							return sessionOf(made.workspace);
						}, ctx);
						const message = { id: `brief:${session}`, text: workerBrief(name, brief) };
						await store.addWorker(
							{
								thing,
								worker: {
									session,
									name,
									call,
									awaiting: true,
									last: null,
									unheard: false,
									stopping: false,
									seen: { answered: 0, ended: 0 },
									outgoing: [message],
								},
							},
							ctx,
						);
						// The brief is stored: a send that fails here is the watcher's to make.
						await runtime.value.host
							.root((root) => deliver(thing, session, coordinator, [message], root), ctx)
							.catch(() => {});
						return { session };
					};
					const started = starting.then(begin);
					starting = started.catch(() => {});
					return started;
				},
				tell: async ({ session, message, call }, ctx) => {
					const { coordinator } = await workerOf(session, ctx);
					const outgoing = { id: `tell:${call}`, text: message };
					await store.queue({ thing, session, message: outgoing }, ctx);
					await runtime.value.host
						.root((root) => deliver(thing, session, coordinator, [outgoing], root), ctx)
						.catch(() => {});
					return null;
				},
				report: async ({ session }, ctx) => {
					await workerOf(session, ctx);
					return runtime.value.host.root(async (root) => {
						const { state, answers } = await (await root.get(SessionControl, { session })).answer(
							{ entries: 20 },
							root,
						);
						return { state, text: answers.at(-1)?.text ?? "" };
					}, ctx);
				},
				stop: async ({ session }, ctx) => {
					await workerOf(session, ctx);
					await store.stopping({ thing, session, on: true }, ctx);
					const answer = await runtime.value.host.root(
						async (root) => (await root.get(SessionControl, { session })).stop({}, root),
						ctx,
					);
					// Nothing ran: a later stop is a person's.
					if (!answer.stopped) await store.stopping({ thing, session, on: false }, ctx);
					return answer;
				},
				setLimit: ({ limit }, ctx) => store.setLimit({ thing, limit }, ctx),
			};
		},
		making: async ({ thing, workspace, input }, ctx) => {
			const place = await ctx.get(WorkspaceKindOf, { workspace });
			if ((await until(place.kind, (kind) => kind !== undefined, ctx)) !== Project.name) {
				throw invalid("args", "ronsanzone.projects: a coordinator belongs in a project", {
					message: messages.message("onlyProjects"),
				});
			}
			const board = { ...EMPTY, limit: input.limit ?? DEFAULT_LIMIT };
			await (await ctx.get(Coordinators, {})).put({ thing, workspace, board }, ctx);
		},
		// Retried until it succeeds; a crash between the session's make and its record leaves one session too many.
		made: async ({ thing, workspace, input }, ctx) => {
			const store = await ctx.get(Coordinators, {});
			const row = await store.read({ thing }, ctx);
			if (row === null || row.board.coordinator !== null) return;
			const things = await ctx.get(Things, {});
			const made = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace, name: "Coordinator", input: input.model === undefined ? {} : { model: input.model }, by: BY },
				ctx,
			);
			await makeThing(
				things,
				InstructionsKind,
				{ workspace: made.workspace, name: RULES_NAME, input: { text: COORDINATOR_RULES }, by: BY },
				ctx,
			);
			await store.setCoordinator({ thing, session: sessionOf(made.workspace) }, ctx);
		},
		// Its sessions stay: they hold the person's conversations.
		deleted: async (thing, ctx) => {
			await (await ctx.get(Coordinators, {})).clear({ thing }, ctx);
		},
	});
});

/** The machine a project's sessions start on. */
async function machineOf(workspace: WorkspaceId, ctx: Parameters<typeof nearestDefaults>[1]) {
	const { location } = await nearestDefaults(workspace, ctx);
	if (location === null) throw invalid("args", "this project's sessions start in no folder: leave folder out");
	return location.kind === "folder" ? location.location.machine : location.machine;
}
