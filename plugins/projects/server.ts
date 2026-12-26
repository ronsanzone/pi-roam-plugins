// The coordinator kind on the server: made in a project, it makes its session with the rules; that session's agents, and
// no others, start workers and write to them.
import {
	defineFacet,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Ctx as Scope,
	type SessionId,
	type Static,
	sessionOf,
	until,
	uuidv7,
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
import {
	CoordinatorKind,
	DEFAULT_LIMIT,
	EMPTY,
	type Offer,
	type Pressed,
	PressedEntry,
	type StartArgs as StartSchema,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import { awayRefusal, boardOf, secondFrom, working } from "./rules.ts";
import { Coordinators, serveStore } from "./store.ts";
import { answersOf, BRIEF, deliver, factsOf, send, serveWatch } from "./watch.ts";

const BY = { kind: "plugin", plugin: projectsPlugin.name, name: "Coordinator" } as const;

type Ctx = Scope<PiRoamPrincipal>;
type StartArgs = Static<typeof StartSchema>;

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
			const coordinating = async (ctx: Ctx) => {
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
			const workerOf = async (session: SessionId, ctx: Ctx) => {
				const found = await coordinating(ctx);
				const worker = found.board.workers.find((each) => each.session === session);
				if (worker === undefined) throw invalid("args", `no worker of yours is session ${session}: see list`);
				// Archived or deleted by a person: nothing reaches its session.
				const away = awayRefusal(worker);
				if (away !== undefined) throw invalid("args", away);
				return { ...found, worker };
			};
			/** Sends `text` to the coordinator as the person who pressed, drawn as `pressed`. */
			const say = async (text: string, pressed: Pressed, ctx: Ctx) => {
				const { principal } = ctx;
				if (principal?.kind !== "person") throw forbidden("Only a person presses this.");
				const coordinator = (await store.read({ thing }, ctx))?.board.coordinator;
				if (coordinator === undefined || coordinator === null)
					throw invalid("args", "there is no coordinator session yet");
				await runtime.value.host.root(
					(root) =>
						send(
							coordinator,
							{ id: `pressed:${uuidv7()}`, text },
							{ kind: "person", person: principal.person, name: principal.name },
							root,
							{ kind: PressedEntry.kind, data: pressed },
						),
					ctx,
				);
			};
			const begin = (
				{
					name,
					brief,
					goal,
					folder,
					model,
					call,
				}: Omit<StartArgs, "goal"> & { goal?: string | undefined; call: string },
				ctx: Ctx,
			) => {
				const start = async () => {
					const { board, workspace, coordinator } = await coordinating(ctx);
					const known = board.workers.find((worker) => worker.call === call);
					if (known !== undefined) return { session: known.session };
					const aimed = goal === undefined ? undefined : board.goals.find(({ id }) => id === goal);
					if (goal !== undefined && aimed === undefined)
						throw invalid("args", `no goal ${goal}: make it with goal first`);
					// Counted as the sessions are now: a run a person started in a worker takes a place as any other.
					const facts = await runtime.value.host.root(
						(root) =>
							factsOf(
								board.workers.map((worker) => worker.session),
								root,
							),
						ctx,
					);
					if (working(board, facts).length >= board.limit) {
						throw invalid(
							"args",
							`${board.limit} workers are at work, the limit: start this once news of a finished one comes`,
							{ message: messages.message("limitReached", String(board.limit)) },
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
						const made = await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by: BY }, root);
						return sessionOf(made.workspace);
					}, ctx);
					const message = { id: `${BRIEF}${session}`, text: workerBrief(name, brief, board.aim, aimed) };
					await store.addWorker(
						{
							thing,
							worker: {
								session,
								name,
								call,
								goal: goal ?? null,
								awaiting: true,
								note: "",
								startedAt: Date.now(),
								last: null,
								news: [],
								more: 0,
								stopping: false,
								seen: { answered: 0, ended: 0 },
								outgoing: [message],
								away: null,
							},
						},
						ctx,
					);
					// The brief is stored: a send that fails here is the watcher's to make.
					await runtime.value.host
						.root((root) => deliver(thing, session, coordinator, [message], aimed?.title ?? null, root), ctx)
						.catch(() => {});
					return { session };
				};
				const started = starting.then(start);
				starting = started.catch(() => {});
				return started;
			};
			return {
				board: () => self.derive([row], ([{ rows }]) => boardOf(rows[0]?.board ?? EMPTY)),
				plan: () => self.derive([row], ([{ rows }]) => rows[0]?.board ?? EMPTY),
				start: begin,
				begin,
				tell: async ({ session, message, call }, ctx) => {
					const { coordinator } = await workerOf(session, ctx);
					const outgoing = { id: `tell:${call}`, text: message };
					await store.queue({ thing, session, message: outgoing, now: Date.now() }, ctx);
					await runtime.value.host
						.root((root) => deliver(thing, session, coordinator, [outgoing], null, root), ctx)
						.catch(() => {});
					return null;
				},
				saveGoal: async (goal, ctx) => {
					const { board } = await coordinating(ctx);
					const before = board.goals.find(({ id }) => id === goal.id);
					if (before === undefined && (goal.title === undefined || goal.done === undefined)) {
						throw invalid("args", `goal ${goal.id} is new: give its title and what done means`);
					}
					const after = { ...before, ...goal };
					if (goal.state === "waiting" && !goal.ask)
						throw invalid("args", "waiting needs ask: the question for the person");
					if (goal.state === "done") {
						if (!after.result) throw invalid("args", "done needs result: what came of it, in a sentence");
						const busy = board.workers.filter((worker) => worker.awaiting && worker.goal === goal.id);
						if (busy.length > 0) {
							throw invalid(
								"args",
								`${busy.map(({ name }) => name).join(", ")} still works on ${goal.id}: wait for it or stop it`,
							);
						}
					}
					return store.saveGoal({ thing, goal, now: Date.now() }, ctx);
				},
				offer: async ({ offers }, ctx) => {
					await coordinating(ctx);
					const made = offers.map((each): Offer => ({ id: uuidv7(), ...each, state: "offered" }));
					await store.offer({ thing, offers: made }, ctx);
					return { ids: made.map(({ id }) => id) };
				},
				note: async ({ text }, ctx) => {
					const found = await store.read({ thing }, ctx);
					const worker = found?.board.workers.find(
						(each) => caller.kind === "agent" && each.session === caller.session,
					);
					if (worker === undefined)
						throw forbidden("Only a worker of this project's coordinator notes what it does.");
					return store.note({ thing, session: worker.session, text }, ctx);
				},
				setAim: ({ aim }, ctx) => store.setAim({ thing, aim }, ctx),
				takeOffers: async ({ ids }, ctx) => {
					const taken = await store.choose({ thing, ids, state: "started" }, ctx);
					if (taken.length === 0) return null;
					const lines = taken.map(({ title, why }) => `- ${title}: ${why}`);
					await say(
						`Start what you suggested:\n${lines.join("\n")}`,
						{ titles: taken.map(({ title }) => title) },
						ctx,
					);
					return null;
				},
				dismissOffers: async ({ ids }, ctx) => {
					await store.choose({ thing, ids, state: "dismissed" }, ctx);
					return null;
				},
				report: async ({ session, last = 1 }, ctx) => {
					await workerOf(session, ctx);
					return runtime.value.host.root(async (root) => {
						const { state, answers } = await answersOf(session, root);
						const asked = answers.slice(-last);
						// One as it is; several each under its place among them, oldest first.
						const text =
							asked.length < 2
								? (asked[0]?.text ?? "")
								: asked.map((each, at) => `Answer ${at + 1} of ${asked.length}:\n${each.text}`).join("\n\n");
						return { state, text };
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
		// Holders built against an earlier version ask for a report as then, and those of version 2 read its plan.
		accepts: {
			1: { methods: { report: { args: (asked) => asked } } },
			2: { state: { plan: secondFrom }, methods: { report: { args: (asked) => asked } } },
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
