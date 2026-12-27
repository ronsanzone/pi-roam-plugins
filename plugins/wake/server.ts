// The automation kind on the server: made in a session, kept in the store, run by the clock.
import {
	defineFacet,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	sessionOf,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Things, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BoardKind } from "./board.ts";
import { serveClock } from "./clock.ts";
import {
	type Action,
	type ActionInput,
	AUTOMATIONS_MAX,
	type Automation,
	type Change,
	RoutineKind,
	type TriggerInput,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { Runner } from "./own.ts";
import { made, tooOften, toV1, triggerFromV1 } from "./rules.ts";
import { Routines, serveStore } from "./store.ts";
import { inMinutes, nextAfter, problemOf, serverZone, type Trigger } from "./trigger.ts";

const refuse = (problem: string) => invalid("args", `ronsanzone.wake: ${problem}`);

/** The most automations the page shows. */
const BOARD_MAX = 1_000;

/** What an automation shows while its row is on its way. */
const NONE: Automation = {
	action: { kind: "shell", command: "true" },
	trigger: { kind: "every", seconds: 3600 },
	paused: true,
	why: "",
	expires: null,
	timeout: null,
	state: null,
	runs: 0,
	failures: 0,
	next: null,
	running: null,
	history: [],
};

type Definition = Pick<Automation, "action" | "trigger" | "expires" | "timeout">;

const actionOf = (given: ActionInput): Action =>
	given.kind === "prompt" ? { ...given, to: given.to ?? { kind: "session" } } : given;
function triggerOf(given: TriggerInput, now: number): Trigger {
	if (given.kind === "in") return inMinutes(given.minutes, now);
	return given.kind === "every" ? given : { ...given, zone: given.zone ?? serverZone() };
}

/** What `given` makes of `old`, or refused with what is wrong with it. */
function defined(given: Change, old: Definition | undefined, now: number): Definition {
	const action = given.action === undefined ? old!.action : actionOf(given.action);
	const trigger = given.trigger === undefined ? old!.trigger : triggerOf(given.trigger, now);
	const problem = (given.trigger === undefined ? undefined : problemOf(trigger, now)) ?? tooOften(action, trigger);
	if (problem !== undefined) throw refuse(problem);
	let expires = old?.expires ?? null;
	if (given.expires === null) expires = null;
	else if (given.expires !== undefined) {
		const end: Trigger = { kind: "once", at: given.expires, zone: serverZone() };
		const wrong = problemOf(end, now);
		if (wrong !== undefined) throw refuse(`expires: ${wrong}`);
		expires = nextAfter(end, now);
		if ((nextAfter(trigger, now) ?? now) > expires!) throw refuse("it would expire before it first runs");
	}
	const timeout = given.timeout === undefined ? (old?.timeout ?? null) : given.timeout;
	if (timeout !== null && action.kind === "prompt" && action.to.kind === "session")
		throw refuse("a prompt to this session has no timeout: the session's own work isn't cut off");
	return { action, trigger, expires, timeout };
}

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	serveStore(host);
	serveClock(host);
	thingServer(host, BoardKind, {
		implement: ({ self }) => {
			const store = self.get(Routines, {});
			const things = self.get(Things, {});
			const stored = self.liveQuery(store.rows.every, {}, { first: BOARD_MAX });
			/** Names by thing, read again as the rows change. */
			const names = self.writable<Readonly<Record<string, string>>>({});
			self.on(stored, async ({ value: { rows } }, ctx) => {
				const read = await Promise.all(
					rows.map(async ({ thing }) => [thing, (await things.nameOf({ thing }, ctx)) ?? ""] as const),
				);
				names.set(Object.fromEntries(read));
			});
			return {
				rows: () =>
					self.derive([stored, names], ([{ rows }, named]) =>
						rows.map(({ thing, workspace, routine }) => ({
							thing,
							workspace,
							name: named[thing] ?? "",
							automation: routine,
						})),
					),
			};
		},
		making: async () => {},
	});
	thingServer(host, RoutineKind, {
		accepts: {
			1: {
				state: { routine: toV1 },
				methods: {
					change: {
						args: ({ instruction, schedule }) => ({
							...(instruction === undefined
								? {}
								: {
										action: {
											kind: "prompt" as const,
											prompt: instruction,
											to: { kind: "session" as const },
										},
									}),
							...(schedule === undefined ? {} : { trigger: triggerFromV1(schedule) }),
						}),
					},
				},
			},
		},
		implement: ({ thing, self }) => {
			const store = self.get(Routines, {});
			const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			return {
				routine: () => self.derive([row], ([{ rows }]) => rows[0]?.routine ?? NONE),
				change: async (given, ctx) => {
					const old = (await store.all({}, ctx)).find((each) => each.thing === thing)?.routine;
					if (old === undefined) return null;
					const now = Date.now();
					const to = { ...defined(given, old, now), ...(given.state === undefined ? {} : { state: given.state }) };
					const rescheduled = given.trigger !== undefined || given.expires !== undefined;
					return store.change({ thing, to, rescheduled, now }, ctx);
				},
				setPaused: ({ paused }, ctx) => store.setPaused({ thing, paused, now: Date.now() }, ctx),
				// The clock's next look starts it.
				runNow: async (_args, ctx) => {
					if ((await store.byHand({ thing, id: uuidv7(), now: Date.now() }, ctx)) === null)
						throw invalid("args", "ronsanzone.wake: its last run is still under way", {
							message: messages.message("busy"),
						});
					return null;
				},
			};
		},
		making: async ({ thing, workspace, input }, ctx) => {
			const place = await ctx.get(WorkspaceKindOf, { workspace });
			if ((await until(place.kind, (kind) => kind !== undefined, ctx)) !== SessionWorkspace.name) {
				throw invalid("args", "ronsanzone.wake: an automation belongs in a session", {
					message: messages.message("onlySessions"),
				});
			}
			const store = await ctx.get(Routines, {});
			if ((await store.all({}, ctx)).filter((row) => row.workspace === workspace).length >= AUTOMATIONS_MAX) {
				throw invalid("args", `ronsanzone.wake: this session has ${AUTOMATIONS_MAX} automations, the limit`, {
					message: messages.message("tooMany", String(AUTOMATIONS_MAX)),
				});
			}
			const now = Date.now();
			const routine = made({ ...defined(input, undefined, now), state: input.state ?? null }, now);
			await store.put({ thing, workspace, routine }, ctx);
		},
		deleted: async (thing, ctx) => {
			const store = await ctx.get(Routines, {});
			const row = (await store.all({}, ctx)).find((each) => each.thing === thing);
			await store.clear({ thing }, ctx);
			if (row?.routine.running == null) return;
			const { id, send } = row.routine.running;
			// A session deleted with it has no worker to tell.
			await ctx
				.get(Runner, { session: sessionOf(row.workspace) })
				.then((runner) => runner.stop({ id: send === null ? id : `${id}:send` }, ctx))
				.catch(() => {});
		},
	});
});
