// The routine kind on the server: made in a session, kept in the store, run by the clock.
import { defineFacet, type FacetHost, invalid, type PiRoamPrincipal, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { send, serveClock } from "./clock.ts";
import { ROUTINES_MAX, type Routine, RoutineKind, type ScheduleInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { resumed } from "./rules.ts";
import { problemOf, type Schedule, serverZone } from "./schedule.ts";
import { Routines, serveStore } from "./store.ts";

/** What a routine shows while its row is on its way. */
const NONE: Routine = {
	instruction: "",
	schedule: { kind: "every", minutes: 60 },
	paused: true,
	next: null,
	running: null,
	history: [],
};

/** `given` with its zone, or refused with what is wrong with it. */
function checked(given: ScheduleInput, now: number): Schedule {
	const schedule: Schedule = given.kind === "every" ? given : { ...given, zone: given.zone ?? serverZone() };
	const problem = problemOf(schedule, now);
	if (problem !== undefined) throw invalid("args", `ronsanzone.wake: ${problem}`);
	return schedule;
}

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	serveStore(host);
	serveClock(host);
	thingServer(host, RoutineKind, {
		implement: ({ thing, self }) => {
			const store = self.get(Routines, {});
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			return {
				routine: () => self.derive([row], ([{ rows }]) => rows[0]?.routine ?? NONE),
				change: ({ instruction, schedule }, ctx) => {
					const now = Date.now();
					return store.change(
						{
							thing,
							...(instruction === undefined ? {} : { instruction }),
							...(schedule === undefined ? {} : { schedule: checked(schedule, now) }),
							now,
						},
						ctx,
					);
				},
				setPaused: ({ paused }, ctx) => store.setPaused({ thing, paused, now: Date.now() }, ctx),
				runNow: async (_args, ctx) => {
					const run = await store.byHand({ thing, id: uuidv7(), now: Date.now() }, ctx);
					if (run === null)
						throw invalid("args", "ronsanzone.wake: its last run is still under way", {
							message: messages.message("busy"),
						});
					// The run is stored: a send that fails here is the clock's to make.
					await runtime.value.host
						.root(async (root) => {
							const found = (await store.all({}, root)).find((each) => each.thing === thing);
							if (found !== undefined) await send(thing, found.workspace, found.routine, run, root);
						}, ctx)
						.catch(() => {});
					return null;
				},
			};
		},
		making: async ({ thing, workspace, input }, ctx) => {
			const place = await ctx.get(WorkspaceKindOf, { workspace });
			if ((await until(place.kind, (kind) => kind !== undefined, ctx)) !== SessionWorkspace.name) {
				throw invalid("args", "ronsanzone.wake: a routine belongs in a session", {
					message: messages.message("onlySessions"),
				});
			}
			const store = await ctx.get(Routines, {});
			const there = (await store.all({}, ctx)).filter((row) => row.workspace === workspace);
			if (there.length >= ROUTINES_MAX) {
				throw invalid("args", `ronsanzone.wake: this session has ${ROUTINES_MAX} routines, the limit`, {
					message: messages.message("tooMany", String(ROUTINES_MAX)),
				});
			}
			const now = Date.now();
			const { instruction } = input;
			const routine: Routine = {
				instruction,
				schedule: checked(input.schedule, now),
				paused: false,
				next: null,
				running: null,
				history: [],
			};
			await store.put({ thing, workspace, routine: resumed(routine, now) }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Routines, {})).clear({ thing }, ctx);
		},
	});
});
