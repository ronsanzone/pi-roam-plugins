// A session's agent makes and keeps its own automations; the worker does their jobs.
import {
	arr,
	bool,
	defineFacet,
	described,
	idOf,
	int,
	invalid,
	nullable,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	HarnessPlugins,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	topLevel,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Act, type BoardId, BoardKind, type Elsewhere } from "./board.ts";
import {
	type ActionGiven,
	Address,
	type Automation,
	AutomationId,
	AutomationKind,
	bodyOf,
	Json,
	TriggerGiven,
} from "./contract.ts";
import { modelOf } from "./models.ts";
import { isOwn, jobOf, LIMIT } from "./rules.ts";
import { deletedBy, runnerExtension, serveRunner } from "./runner.ts";
import { serverZone, stamp, zoneOf } from "./trigger.ts";

type Scope = Parameters<Parameters<typeof chord>[0]>[0];
type Here = SessionObjects["here"];

const WHICH = described(AutomationId, "From list or make: one of another session too");
const TRIGGER =
	'`trigger`, one of: `{ kind: "in", minutes: 20 }` and `{ kind: "once", at: "2027-01-31T17:00" }` run once; ' +
	'`{ kind: "every", minutes: 30 }` (or `seconds`, `hours`; at least 15 seconds, a minute for a prompt); ' +
	'`{ kind: "days", days: ["mon", "fri"], time: "08:00" }` (without `days`: every day); `{ kind: "cron", cron: ' +
	'"0 8 * * 1-5" }`. Times are 24-hour wall-clock times in `zone` (`America/New_York`), this machine\'s when left out; ' +
	'never with a Z or an offset.\n`{ kind: "event" }` runs it whenever its `address` (in what you get back) is called: ' +
	'`curl -d \'{"branch":"main"}\' <address>`, from a git hook, a build or a Shortcut, on this machine at `address.here`, ' +
	"from elsewhere at `address.outside`. At most 16 KB, JSON or text. Code reads it as `event.data`, a command in " +
	"`$AUTOMATION_EVENT`, a prompt gets it below. Each call is one run, one after another; 20 may wait. The address is a " +
	"secret: put it only where it is called from. A run by hand has no call: `event` is null then, so write `event?.data`.";
const ACTION =
	'`action`, one of:\n- `{ kind: "prompt", prompt }` starts an agent: you, in this conversation, which every run makes ' +
	'longer; or with `to: "fresh"` a new agent each time that knows only the prompt (cheaper; its answer is kept with ' +
	"the automation, you don't hear it), on your model or on `model` (a model's id, such as \"claude-haiku-5-5\").\n" +
	'- `{ kind: "shell", command }` runs a command where you work, without a model. It failed if it exits with another ' +
	"code than 0.\n" +
	'- `{ kind: "code", code }` runs JavaScript without a model: the body of a script as you write them, with all your ' +
	"`tools`. It reads `state` (null at first), `now` (ms) and `runs` (how many before). What it prints with `console.log` " +
	"is the run's text (its last 4,000 characters are kept). It returns nothing, or `{ state?, done?, send? }`: `state` " +
	"(JSON) is kept for the next run; `done: true` ends it for good; `send: { prompt, to?, model? }` starts an agent, " +
	"`to` and `model` as above. It fails by throwing; `tools.bash` doesn't throw for a failed command: check its " +
	"`exitCode`. So look often with code, and send only when there is something to do:\n" +
	'`const { output } = await tools.bash({ command: "gh pr checks 12 --json name,state" }); if (output === state) ' +
	'return; return { state: output, ...(state !== null && { send: { prompt: "The checks of PR 12 changed: " + output } }) };`';
const REST =
	'`expires` ("2027-01-31T17:00") ends it for good. `timeout` (seconds) cuts a run off; an hour when left out, never for ' +
	"a prompt to you. A due time that comes while a run is under way is skipped. After five failures in a row it pauses " +
	"itself and tells the person. A tool that code calls and that isn't there (an MCP server that is away) is no failure " +
	"for a day: it tries again at each due time.";

const RunTold = obj({
	due: str(),
	state: str(),
	said: str(),
	seconds: opt(int()),
	byHand: opt(bool()),
	skipped: opt(int()),
	missed: opt(int()),
});
/** What a call says of an automation, times in its own zone; `get` says it whole. */
const Told = obj({
	automation: AutomationId,
	name: str(),
	/** Left out: yours. */
	session: opt(obj({ id: str(), name: str(), archived: opt(bool()) })),
	action: obj({ kind: str(), text: str(), to: opt(str()), model: opt(ModelChoice) }),
	trigger: str(),
	next: nullable(str()),
	paused: opt(bool()),
	why: opt(str()),
	expires: opt(str()),
	timeout: opt(int()),
	running: opt(str()),
	/** Calls of its address that wait. */
	waiting: opt(int()),
	/** The tool its code lacks. */
	waitsFor: opt(str()),
	address: opt(Address),
	runs: int(),
	last: nullable(RunTold),
	state: opt(Json),
	history: opt(arr(RunTold)),
});

const cut = (text: string, max: number) =>
	text.length <= max ? text : `${text.slice(0, max)}… (${text.length} characters)`;
const tail = (text: string, max: number) => (text.length <= max ? text : `…${text.slice(-max)}`);

function told(id: AutomationId, name: string, automation: Automation, whole?: { readonly runs: number }) {
	const { action, trigger, paused, why, next, expires, timeout, state, running, history, runs } = automation;
	const { waiting, waits } = automation;
	const zone = zoneOf(trigger);
	const run = (
		{ due, state, said, at, ended, manual, skipped, missed }: Automation["history"][number],
		max: number,
	) => ({
		due: stamp(due, zone),
		state,
		said: tail(said, max),
		...(ended === null ? {} : { seconds: Math.round((ended - at) / 1000) }),
		...(manual ? { byHand: true } : {}),
		...(skipped === 0 ? {} : { skipped }),
		...(missed === 0 ? {} : { missed }),
	});
	const text = bodyOf(action);
	return {
		automation: id,
		name,
		action: {
			kind: action.kind,
			text: whole === undefined ? cut(text, 300) : text,
			...(action.kind === "prompt" ? { to: action.to.kind } : {}),
			...(action.kind === "prompt" && action.to.kind === "fresh" && action.to.model !== undefined
				? { model: action.to.model }
				: {}),
		},
		trigger: inWords(automation),
		next: next === null ? null : stamp(next, zone),
		...(paused ? { paused } : {}),
		...(why === "" ? {} : { why }),
		...(expires === null ? {} : { expires: stamp(expires, zone) }),
		...(isOwn(action) ? {} : { timeout: timeout ?? LIMIT }),
		...(running === null ? {} : { running: `since ${stamp(running.at, zone)}` }),
		...(waiting === 0 ? {} : { waiting }),
		...(waits === null ? {} : { waitsFor: waits.for }),
		runs,
		last: history[0] === undefined ? null : run(history[0], 300),
		...(whole === undefined ? {} : { state, history: history.slice(0, whole.runs).map((one) => run(one, 1_000)) }),
	};
}

function inWords({ trigger }: Automation): string {
	switch (trigger.kind) {
		case "event":
			return "when its address is called";
		case "cron":
			return `cron ${trigger.cron} ${trigger.zone}`;
		case "every":
			return `every ${trigger.seconds} seconds`;
		case "once":
			return `once, at ${trigger.at.replace("T", " ")} ${trigger.zone}`;
	}
}
const clock = () => ({ now: stamp(Date.now(), serverZone()) });

const open = (automation: AutomationId, ctx: Scope) => getThingWith(AutomationKind, automation, "edit", ctx);
const place = async (here: Here, ctx: Scope) => (await until(here.info, () => true, ctx)).workspace;

/** The session's automations with their names. */
async function all(here: Here, ctx: Scope) {
	const things = await ctx.get(ThingsList, { workspace: await place(here, ctx), kind: AutomationKind.name, from: "" });
	const { rows } = await until(things.list, () => true, ctx);
	return rows.flatMap((row) => {
		const id = idOf(AutomationKind, row);
		return row.hidden || id === undefined ? [] : [{ id, name: row.name }];
	});
}
async function read(id: AutomationId, ctx: Scope): Promise<Automation> {
	const ref = await getThingWith(AutomationKind, id, "read", ctx);
	return (await until(ref.automation, (now) => now !== null, ctx))!;
}
/** An automation an agent names: one of its own session, or of another with the way to it. */
type Found = {
	readonly name: string;
	readonly read: () => Promise<Automation>;
	readonly elsewhere?: Pick<Elsewhere, "session" | "sessionName" | "archived">;
	readonly address: (renew: boolean) => Promise<Address>;
	/** Does it to one of another session. */
	readonly act?: (act: Act) => Promise<unknown>;
};
async function find(id: AutomationId, here: Here, main: () => Promise<boolean>, ctx: Scope): Promise<Found> {
	const own = (await all(here, ctx)).find((each) => each.id === id);
	if (own !== undefined)
		return {
			name: own.name,
			read: () => read(id, ctx),
			address: async (renew) => (await open(id, ctx)).address({ renew }, ctx),
		};
	const board = await boardOf(here, main, ctx);
	const found = await board.one({ thing: id }, ctx);
	if (found === null) throw invalid("args", `there is no automation ${id}: see list`);
	return {
		name: found.name,
		read: async () => (await board.one({ thing: id }, ctx))?.automation ?? found.automation,
		elsewhere: found,
		address: (renew) => board.address({ thing: id, renew }, ctx),
		act: (act) => board.act({ thing: id, act }, ctx),
	};
}
/** The way to the automations of other sessions: for the session's own agent, not for those it or an automation starts. */
async function boardOf(here: Here, main: () => Promise<boolean>, ctx: Scope) {
	if (!(await main())) throw invalid("args", "only a session's own agent reaches the automations of other sessions");
	const things = await ctx.get(ThingsList, { workspace: await place(here, ctx), kind: BoardKind.name, from: "" });
	const { rows } = await until(things.list, () => true, ctx);
	const board = rows.filter((row) => !row.hidden).map((row) => idOf(BoardKind, row) as BoardId | undefined)[0];
	if (board === undefined) throw invalid("args", "the automations of other sessions are hidden here");
	return getThingWith(BoardKind, board, "manage", ctx);
}
const sessionOf = ({ session, sessionName, archived }: Pick<Elsewhere, "session" | "sessionName" | "archived">) => ({
	session: { id: session as string, name: sessionName, ...(archived ? { archived } : {}) },
});
/** An automation as it is now, told; with its address, or a `"new"` one, where it is called and that is asked for. */
async function tellOne(id: AutomationId, found: Found, whole?: { readonly runs: number }, address?: "its" | "new") {
	const now = await found.read();
	return {
		...told(id, found.name, now, whole),
		...(now.trigger.kind === "event" && address !== undefined
			? { address: await found.address(address === "new") }
			: {}),
		...(found.elsewhere === undefined ? {} : sessionOf(found.elsewhere)),
	};
}

/** An action as an agent gives it: a model by its id, or whole. */
const ActionAsked = obj({
	kind: oneOf("prompt", "shell", "code"),
	prompt: opt(str({ max: 20_000 })),
	command: opt(str({ max: 20_000 })),
	code: opt(str({ max: 60_000 })),
	to: opt(oneOf("session", "fresh")),
	model: opt(described(Json, "A model's id, or { provider, model, thinking }")),
});
async function actionFrom(
	{ model, ...rest }: Static<typeof ActionAsked>,
	here: Here,
	ctx: Scope,
): Promise<ActionGiven> {
	return { ...rest, ...(model == null ? {} : { model: await modelOf(model, here, ctx) }) };
}

const Fields = {
	expires: opt(nullable(str({ max: 40 }))),
	timeout: opt(nullable(int())),
	state: opt(Json),
};
/** How long `run` waits for a run that isn't the caller's own. */
const WAIT = 120_000;

export default defineFacet((host, self) => {
	serveRunner(host);
	self.contribute(HarnessPlugins, [runnerExtension]);
	thingTools(self, AutomationKind, {
		description:
			"Automations: run a prompt, a shell command or code at set times, once (a reminder) or again and again, also " +
			"while nobody is here; use them instead of waiting, sleeping or polling.",
		tools: ({ here }) => [
			defineTool({
				name: "make",
				description:
					"Makes an automation in your session. Write a prompt for a reader who sees only it: what to do, where to look, " +
					`what to answer, and what to do when a source is missing.\n${TRIGGER}\n${ACTION}\n${REST}\nTry shell and code ` +
					"with `run` before you say it works, and tell the person when it runs next, in their words.",
				parameters: obj({ name: str({ min: 1, max: 120 }), action: ActionAsked, trigger: TriggerGiven, ...Fields }),
				structuredOutputSchema: obj({ now: str(), saved: Told }),
				execute: async ({ name, action, ...rest }, _api, context) =>
					answered(
						await chord(async (ctx) => {
							const input = { action: await actionFrom(action, here, ctx), ...rest };
							const made = await makeAsAgents(here, undefined, AutomationKind, { name, input }, ctx);
							return {
								...clock(),
								saved: await tellOne(
									made as AutomationId,
									await find(made as AutomationId, here, async () => false, ctx),
									undefined,
									"its",
								),
							};
						}, context),
					),
			}),
			defineTool({
				name: "list",
				description:
					"Your session's automations in short: what each does, when it runs next and how its last run went. `get` " +
					"tells one whole. With `everywhere: true` those of all sessions: `session` says whose each is, and every tool " +
					"here but make takes them as your own.",
				parameters: obj({ everywhere: opt(bool()) }),
				structuredOutputSchema: obj({ now: str(), automations: arr(Told) }),
				replay: "safe",
				execute: async ({ everywhere }, api, context) =>
					answered(
						await chord(async (ctx) => {
							const automations = [];
							for (const { id, name } of await all(here, ctx))
								automations.push(told(id, name, await read(id, ctx)));
							if (everywhere === true) {
								const mine = (await place(here, ctx)) as string;
								for (const one of await (await boardOf(here, () => topLevel(api, context), ctx)).every({}, ctx))
									if (one.session !== mine)
										automations.push({ ...told(one.thing, one.name, one.automation), ...sessionOf(one) });
							}
							return { ...clock(), automations };
						}, context),
					),
			}),
			defineTool({
				name: "get",
				description:
					"One automation whole: its action, the `state` its code keeps, and its newest runs (`runs` of them, 5 when left " +
					"out, 20 are kept). `skipped`: due times that passed while that run was under way; `missed`: before it, while Pi " +
					"was off.",
				parameters: obj({ automation: WHICH, runs: opt(int({ min: 1, max: 20 })) }),
				structuredOutputSchema: obj({ now: str(), automation: Told }),
				replay: "safe",
				execute: async ({ automation, runs }, api, context) =>
					answered(
						await chord(async (ctx) => {
							const found = await find(automation, here, () => topLevel(api, context), ctx);
							return { ...clock(), automation: await tellOne(automation, found, { runs: runs ?? 5 }, "its") };
						}, context),
					),
			}),
			defineTool({
				name: "change",
				description:
					"Changes an automation: only the fields given, `trigger` and `action` whole and as in make. A new trigger counts " +
					"from now. `paused: true` stops its runs and keeps it. `null` takes `expires` or `timeout` away. `newAddress: true` " +
					"gives one that is called another address; the old one is dead.",
				parameters: obj({
					automation: WHICH,
					name: opt(str({ min: 1, max: 120 })),
					paused: opt(bool()),
					newAddress: opt(bool()),
					action: opt(ActionAsked),
					trigger: opt(TriggerGiven),
					...Fields,
				}),
				structuredOutputSchema: obj({ now: str(), saved: Told }),
				execute: async ({ automation, name, paused, newAddress, action, ...rest }, api, context) =>
					answered(
						await chord(async (ctx) => {
							const found = await find(automation, here, () => topLevel(api, context), ctx);
							// Told again only where it may be news: it is a secret.
							const address = newAddress === true ? "new" : rest.trigger === undefined ? undefined : "its";
							if (found.act !== undefined) {
								const change = {
									...rest,
									...(action === undefined ? {} : { action: await actionFrom(action, here, ctx) }),
								};
								await found.act({
									...(Object.keys(change).length === 0 ? {} : { change }),
									...(name === undefined ? {} : { name }),
									...(paused === undefined ? {} : { paused }),
								});
								return {
									...clock(),
									saved: await tellOne(automation, { ...found, name: name ?? found.name }, undefined, address),
								};
							}
							const ref = await open(automation, ctx);
							const workspace = await ctx.get(Workspace, { workspace: await place(here, ctx) });
							const rename = withTicks(workspace, "rename");
							if (name !== undefined && rename === undefined)
								throw invalid("args", "you may not rename things here");
							const fields = {
								...rest,
								...(action === undefined ? {} : { action: await actionFrom(action, here, ctx) }),
							};
							// First what may be refused, so that a refused change leaves the name too.
							await ref.change(fields, ctx);
							if (name !== undefined) {
								await rename!.renameThing({ thing: automation, name }, ctx);
								// The page reads the names again with a change.
								await ref.change({}, ctx);
							}
							if (paused !== undefined) await ref.setPaused({ paused }, ctx);
							return {
								...clock(),
								saved: await tellOne(automation, { ...found, name: name ?? found.name }, undefined, address),
							};
						}, context),
					),
			}),
			defineTool({
				name: "run",
				description:
					"Runs an automation now, beside its schedule, and answers what it came to; a prompt to you only starts: you get " +
					"it once this turn ends. After two minutes it answers `started` alone while the run goes on: see `get`. Refused " +
					"while a run of it is under way. One of another session only starts, whatever it does.",
				parameters: obj({ automation: WHICH }),
				structuredOutputSchema: obj({ started: bool(), run: opt(RunTold), state: opt(Json) }),
				execute: async ({ automation }, api, context) =>
					answered(
						await chord(async (ctx) => {
							const { act } = await find(automation, here, () => topLevel(api, context), ctx);
							if (act !== undefined) {
								await act({ run: true });
								return { started: true };
							}
							const ref = await open(automation, ctx);
							await ref.runNow({}, ctx);
							const mine = (now: Automation) => now.running !== null && isOwn(jobOf(now, now.running).action);
							let timer: ReturnType<typeof setTimeout> | undefined;
							const late = new Promise<null>((resolve) => {
								timer = setTimeout(() => resolve(null), WAIT);
							});
							const over = await Promise.race([
								until(ref.automation, (now) => now !== null && (now.running === null || mine(now)), ctx),
								late,
							]).finally(() => clearTimeout(timer));
							if (over === null || over.running !== null) return { started: true };
							const { last } = told(automation, "", over);
							return { started: true, ...(last === null ? {} : { run: last }), state: over.state };
						}, context),
					),
			}),
			defineTool({
				name: "stop",
				description: "Stops an automation's run under way; its schedule goes on (pause it with change).",
				parameters: obj({ automation: WHICH }),
				structuredOutputSchema: obj({ stopped: bool() }),
				execute: async ({ automation }, api, context) =>
					answered(
						await chord(async (ctx) => {
							const found = await find(automation, here, () => topLevel(api, context), ctx);
							const running = (await found.read()).running !== null;
							if (found.act !== undefined) await found.act({ stop: true });
							else await (await open(automation, ctx)).stop({}, ctx);
							return { stopped: running };
						}, context),
					),
			}),
			defineTool({
				name: "remove",
				description:
					"Deletes an automation with its history, for good, and stops its run under way. One of another session only when " +
					"the person asked for that.",
				parameters: obj({ automation: WHICH }),
				structuredOutputSchema: obj({ removed: bool() }),
				execute: async ({ automation }, api, context) =>
					answered(
						await chord(async (ctx) => {
							// The tick below deletes things of every kind: what this finds is an automation.
							const found = await find(automation, here, () => topLevel(api, context), ctx);
							if (found.act !== undefined) {
								await found.act({ remove: true });
								return { removed: true };
							}
							const workspace = await ctx.get(Workspace, { workspace: await place(here, ctx) });
							const move = withTicks(workspace, "move");
							if (move === undefined) throw invalid("args", "you may not delete things here");
							const now = await found.read();
							const job = now.running === null ? undefined : jobOf(now, now.running).id;
							// It may be answering this very automation: that answer goes on.
							if (job !== undefined) deletedBy.set(job, api.conversationId);
							try {
								await move.removeThing({ thing: automation }, ctx);
							} catch (error) {
								if (job !== undefined) deletedBy.delete(job);
								throw error;
							}
							return { removed: true };
						}, context),
					),
			}),
		],
	});
});
