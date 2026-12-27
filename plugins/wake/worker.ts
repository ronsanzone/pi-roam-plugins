// A session's agent makes and keeps its own automations; the worker does their runs.
import {
	agentTool,
	arr,
	bool,
	defineFacet,
	idOf,
	int,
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
	HarnessPlugins,
	makeAsAgents,
	type SessionObjects,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Action, type Automation, ChangeFields, Json, MakeFields, RoutineId, RoutineKind } from "./contract.ts";
import { runnerExtension, serveRunner } from "./runner.ts";
import { stamp, zoneOf } from "./trigger.ts";

type Scope = Parameters<Parameters<typeof chord>[0]>[0];

const WHICH = "`routine` from list or make";
const TRIGGER =
	'`trigger`: `{ kind: "in", minutes }` or `{ kind: "once", at: "2027-01-31T17:00" }` (runs once), ' +
	'`{ kind: "every", seconds }` (at least 15; 60 for a prompt) or `{ kind: "cron", cron: "0 8 * * 1-5" }`; times are ' +
	"24-hour wall-clock times in `zone` (`America/New_York`), this machine's own when left out.";
const ACTION =
	'`action`: `{ kind: "prompt", prompt, to? }` starts an agent, you by default (`to: { kind: "session" }`: it knows ' +
	'this conversation, and every run adds to it) or `to: { kind: "fresh", model? }`, a new agent each time that knows ' +
	"only the prompt (cheaper; its answer is kept with the automation, you don't hear it). " +
	'`{ kind: "shell", command }` runs a command here with no model. `{ kind: "code", code }` runs JavaScript with no ' +
	"model: a script as you write them, with all your `tools`, that gets `input = { state, now, runs }` (also as " +
	"globals; `state` is null at first, `now` in ms) and returns nothing or `{ state?, done?, send? }`: `state` (JSON) " +
	"is kept for the next run, `done: true` ends it for good, `send: { prompt, to? }` starts an agent. So look often " +
	"with code, and send only when there is something to do. Example: " +
	'`const { output } = await tools.bash({ command: "gh pr checks 12 --json state" }); if (output === state) return; ' +
	'return { state: output, ...(state !== null && { send: { prompt: "The checks of PR 12 changed: " + output } }) };`';
const REST =
	'`expires` ("2027-01-31T17:00") ends it for good; `timeout` (seconds) cuts a run off, not one of your own. ' +
	"After five failures in a row it pauses itself.";

/** What a call says of an automation, times in its own zone. */
const Told = obj({
	routine: RoutineId,
	name: str(),
	action: Action,
	trigger: str(),
	paused: bool(),
	why: opt(str()),
	next: nullable(str()),
	expires: opt(str()),
	timeout: opt(int()),
	state: Json,
	running: bool(),
	runs: arr(obj({ due: str(), state: str(), said: str(), subagent: opt(str()) })),
});

function told(id: RoutineId, name: string, automation: Automation) {
	const { action, trigger, paused, why, next, expires, timeout, state, running, history } = automation;
	const zone = zoneOf(trigger);
	return {
		routine: id,
		name,
		action,
		trigger: inWords(automation),
		paused,
		...(why === "" ? {} : { why }),
		next: next === null ? null : stamp(next, zone),
		...(expires === null ? {} : { expires: stamp(expires, zone) }),
		...(timeout === null ? {} : { timeout }),
		state,
		running: running !== null,
		runs: history.map(({ due, state, said, conversation }) => ({
			due: stamp(due, zone),
			state,
			said,
			...(conversation === null ? {} : { subagent: conversation }),
		})),
	};
}

function inWords({ trigger }: Automation): string {
	switch (trigger.kind) {
		case "cron":
			return `cron ${trigger.cron} ${trigger.zone}`;
		case "every":
			return `every ${trigger.seconds} seconds`;
		case "once":
			return `once, at ${trigger.at.replace("T", " ")} ${trigger.zone}`;
	}
}

const open = (routine: RoutineId, ctx: Scope) => getThingWith(RoutineKind, routine, "edit", ctx);

/** The session's automations, whole. */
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
const oneOfAll = async (routine: RoutineId, here: SessionObjects["here"], ctx: Scope) =>
	(await all(here, ctx)).find((each) => each.routine === routine) ?? null;

/** How long `run` waits for a run that isn't the caller's own. */
const WAIT = 120_000;

export default defineFacet((host, self) => {
	serveRunner(host);
	self.contribute(HarnessPlugins, [runnerExtension]);
	thingTools(self, RoutineKind, {
		description:
			"Automations: run a prompt, a shell command or code at set times, once (a reminder) or again and again, also " +
			"while nobody is here; use them instead of waiting, sleeping or polling.",
		tools: ({ here }) => [
			defineTool({
				name: "make",
				description:
					"Makes an automation in your session. Write a prompt for a reader who sees only it: what to do, where to look, " +
					`what to answer, and what to do when a source is missing. ${TRIGGER} ${ACTION} ${REST} Answers what was saved: ` +
					"tell the person when it runs next, in their words. Try shell and code with `run` before you say it works. " +
					`End one with ${agentTool(Workspace.name, "remove")}.`,
				parameters: obj({ name: str({ min: 1, max: 120 }), ...MakeFields }),
				structuredOutputSchema: obj({ saved: nullable(Told) }),
				execute: async ({ name, ...input }, _api, context) =>
					answered(
						await chord(async (ctx) => {
							const made = await makeAsAgents(here, undefined, RoutineKind, { name, input }, ctx);
							return { saved: await oneOfAll(made as RoutineId, here, ctx) };
						}, context),
					),
			}),
			defineTool({
				name: "list",
				description:
					"Lists your session's automations whole: what each does, when it runs next, its state and its past runs, " +
					"newest first (`missed`: due while Roam wasn't running; `skipped`: due while the run before was under way).",
				parameters: obj({}),
				structuredOutputSchema: obj({ automations: arr(Told) }),
				replay: "safe",
				execute: async (_args, _api, context) =>
					answered({ automations: await chord((ctx) => all(here, ctx), context) }),
			}),
			defineTool({
				name: "change",
				description:
					`Changes an automation (${WHICH}): only the fields given. \`trigger\` and \`action\` as in make; a new trigger ` +
					"counts from now. `paused: true` stops its runs and keeps it. `null` takes `expires` or `timeout` away.",
				parameters: obj({ routine: RoutineId, paused: opt(bool()), ...ChangeFields }),
				structuredOutputSchema: obj({ saved: nullable(Told) }),
				execute: async ({ routine, paused, ...fields }, _api, context) =>
					answered({
						saved: await chord(async (ctx) => {
							const ref = await open(routine, ctx);
							if (Object.keys(fields).length > 0) await ref.change(fields, ctx);
							if (paused !== undefined) await ref.setPaused({ paused }, ctx);
							return oneOfAll(routine, here, ctx);
						}, context),
					}),
			}),
			defineTool({
				name: "run",
				description:
					`Runs an automation now, beside its schedule (${WHICH}), and answers what it came to; a prompt to you only ` +
					"starts: you get it once this turn ends. Refused while a run of it is under way.",
				parameters: obj({ routine: RoutineId }),
				structuredOutputSchema: obj({ started: bool(), state: opt(str()), said: opt(str()) }),
				execute: async ({ routine }, _api, context) =>
					answered(
						await chord(async (ctx) => {
							const ref = await open(routine, ctx);
							await ref.runNow({}, ctx);
							const own = ({ action, running }: Automation) =>
								(running?.send ?? (action.kind === "prompt" ? action : undefined))?.to.kind === "session";
							let timer: ReturnType<typeof setTimeout> | undefined;
							const late = new Promise<undefined>((resolve) => {
								timer = setTimeout(() => resolve(undefined), WAIT);
							});
							const over = await Promise.race([
								until(ref.routine, (now) => now.running === null || own(now), ctx),
								late,
							]).finally(() => clearTimeout(timer));
							const run = over?.running === null ? over.history[0] : undefined;
							return { started: true, ...(run === undefined ? {} : { state: run.state, said: run.said }) };
						}, context),
					),
			}),
		],
	});
});
