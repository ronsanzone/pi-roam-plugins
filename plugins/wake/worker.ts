// A session's agent makes and keeps its own routines.
import {
	agentTool,
	arr,
	bool,
	defineFacet,
	idOf,
	nullable,
	obj,
	opt,
	str,
	ThingsList,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	makeAsAgents,
	type SessionObjects,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Instruction, type Routine, RoutineId, RoutineKind, ScheduleInput } from "./contract.ts";
import { inOrder, stamp, zoneOf } from "./schedule.ts";

type Scope = Parameters<Parameters<typeof chord>[0]>[0];

const ROUTINE = "`routine` from list or make";
const WHEN =
	'`schedule`: `{ kind: "days", days: ["mon", ...], time: "08:00" }`, `{ kind: "every", minutes }` (at least 5) or ' +
	'`{ kind: "once", at: "2027-01-31T17:00" }`; times are 24-hour wall-clock times in `zone` (`America/New_York`), this ' +
	"machine's own when left out.";

/** What a call says of a routine, times in its own zone. */
const Told = obj({
	routine: RoutineId,
	name: str(),
	instruction: str(),
	schedule: str(),
	paused: bool(),
	next: nullable(str()),
	running: bool(),
	runs: arr(obj({ due: str(), state: str(), said: str() })),
});

function told(id: RoutineId, name: string, routine: Routine) {
	const zone = zoneOf(routine.schedule);
	return {
		routine: id,
		name,
		instruction: routine.instruction,
		schedule: inWords(routine),
		paused: routine.paused,
		next: routine.next === null ? null : stamp(routine.next, zone),
		running: routine.running !== null,
		runs: routine.history.map(({ due, state, said }) => ({ due: stamp(due, zone), state, said })),
	};
}

function inWords({ schedule }: Routine): string {
	switch (schedule.kind) {
		case "days":
			return `${inOrder(schedule.days).join(", ")} at ${schedule.time} ${schedule.zone}`;
		case "every":
			return `every ${schedule.minutes} minutes`;
		case "once":
			return `once, at ${schedule.at.replace("T", " ")} ${schedule.zone}`;
	}
}

/** `routine` opened for a change, and what it is after it. */
async function changed(
	routine: RoutineId,
	here: SessionObjects["here"],
	fn: (ref: Awaited<ReturnType<typeof open>>, ctx: Scope) => Promise<unknown>,
	ctx: Scope,
) {
	const ref = await open(routine, ctx);
	await fn(ref, ctx);
	return (await all(here, ctx)).find((each) => each.routine === routine) ?? null;
}
const open = (routine: RoutineId, ctx: Scope) => getThingWith(RoutineKind, routine, "edit", ctx);

/** The session's routines, whole. */
async function all(here: SessionObjects["here"], ctx: Scope) {
	const { workspace } = await until(here.info, () => true, ctx);
	const things = await ctx.get(ThingsList, { workspace, kind: RoutineKind.name, from: "" });
	const { rows } = await until(things.list, () => true, ctx);
	const found = [];
	for (const row of rows) {
		const id = idOf(RoutineKind, row);
		if (row.hidden || id === undefined) continue;
		const ref = await getThingWith(RoutineKind, id, "read", ctx);
		found.push(told(id, row.name, await until(ref.routine, () => true, ctx)));
	}
	return found;
}

export default defineFacet((_host, self) => {
	thingTools(self, RoutineKind, {
		description:
			"Routines: wake this session's agent (you) with an instruction at set times, once (a reminder) or again and " +
			"again, also while nobody is here.",
		tools: ({ here }) => [
			defineTool({
				name: "make",
				description:
					"Makes a routine in your session: at each time you are woken here with `instruction`, as if someone sent it. " +
					"Write it for a reader who sees only this conversation: what to do, where to look, what to answer, and what " +
					"to do when a source is missing. " +
					`${WHEN} Answers what was saved: tell the person when it runs next, in their words. End one with ` +
					`${agentTool(Workspace.name, "remove")}.`,
				parameters: obj({ name: str({ min: 1, max: 120 }), instruction: Instruction, schedule: ScheduleInput }),
				structuredOutputSchema: obj({ saved: nullable(Told) }),
				execute: async ({ name, ...input }, _api, context) =>
					answered(
						await chord(async (ctx) => {
							const made = await makeAsAgents(here, undefined, RoutineKind, { name, input }, ctx);
							return { saved: (await all(here, ctx)).find((each) => each.routine === made) ?? null };
						}, context),
					),
			}),
			defineTool({
				name: "list",
				description:
					"Lists your session's routines whole: what each does, when it runs next, and its past runs, newest first " +
					"(`missed`: due while Roam wasn't running; `skipped`: due while the run before was still under way).",
				parameters: obj({}),
				structuredOutputSchema: obj({ routines: arr(Told) }),
				replay: "safe",
				execute: async (_args, _api, context) =>
					answered({ routines: await chord((ctx) => all(here, ctx), context) }),
			}),
			defineTool({
				name: "change",
				description:
					`Changes a routine (${ROUTINE}): only the fields given. ${WHEN} A new schedule counts from now. \`paused: ` +
					"true` stops its runs and keeps it. Answers what was saved.",
				parameters: obj({
					routine: RoutineId,
					instruction: opt(Instruction),
					schedule: opt(ScheduleInput),
					paused: opt(bool()),
				}),
				structuredOutputSchema: obj({ saved: nullable(Told) }),
				execute: async ({ routine, paused, ...fields }, _api, context) =>
					answered({
						saved: await chord(
							(ctx) =>
								changed(
									routine,
									here,
									async (ref, scope) => {
										if (Object.keys(fields).length > 0) await ref.change(fields, scope);
										if (paused !== undefined) await ref.setPaused({ paused }, scope);
									},
									ctx,
								),
							context,
						),
					}),
			}),
			defineTool({
				name: "run",
				description:
					`Runs a routine now, beside its schedule (${ROUTINE}). You are woken with it once this turn ends. Refused ` +
					"while a run of it is under way.",
				parameters: obj({ routine: RoutineId }),
				structuredOutputSchema: obj({ started: bool() }),
				execute: async ({ routine }, _api, context) => {
					await chord(async (ctx) => (await open(routine, ctx)).runNow({}, ctx), context);
					return answered({ started: true });
				},
			}),
		],
	});
});
