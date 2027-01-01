// The clock: the server sleeps until the next automation is due, starts what is due and follows what runs. No model
// takes part. A run is stored before it is asked for, and the session's worker does a job once: a crash anywhere leads
// to asking again, never to a second run or a lost one.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	idOf,
	type JsonValue,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import {
	type Action,
	AUTOMATIONS_MAX,
	type Automation,
	type AutomationId,
	AutomationKind,
	type CodeResult,
	type Run,
	type Woken,
} from "./contract.ts";
import { type Job, Runner } from "./own.ts";
import { wakePlugin } from "./plugin.ts";
import { cutOff, isOwn, jobOf, lateBy, PATIENCE, untilNext, wakeText, withEvent } from "./rules.ts";
import { Automations, type Row } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;
/** Runs work as the server, outlasting the call that asked for it. */
type AsServer = <T>(work: (root: Root) => Promise<T>) => Promise<T>;

/** The longest sleep: a session may come back from the archive, and the clock may be set, without a word. */
const SLEEP = () => Number(process.env.RONSANZONE_WAKE_TICK_MS) || 30_000;
/** The wait before a worker that went away is asked again, twice as long each time, up to `SLEEP`. */
const AGAIN = 2_000;
/** How long past a run's time its worker may still take to say how it ended. */
const GRACE = () => Number(process.env.RONSANZONE_WAKE_GRACE_MS) || 60_000;
/** How much of what a run said is kept: its end, where the outcome is. */
const KEPT = 4_000;
/** More than all sessions together are likely to hold. */
const ROWS = 40 * AUTOMATIONS_MAX;

export function serveClock(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, wakePlugin.id("clock"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const asServer: AsServer = (work) => runtime.value.host.root((root) => work(root as Root), BACKGROUND_CONTEXT);
		const stored = self.liveQuery(self.get(Automations, {}).rows.every, {}, { first: ROWS });
		const asked: Asked = new Map();
		let timer: ReturnType<typeof setTimeout> | undefined;
		let looking = false;
		let changed = false;
		let over = false;
		const sleep = (ms: number) => {
			clearTimeout(timer);
			if (!over) timer = setTimeout(() => void look(), ms);
		};
		// On a timer of its own: it puts off no due time.
		const again = (ms: number) => void setTimeout(() => void look(), ms);
		const look = async () => {
			if (over) return;
			if (looking) {
				changed = true;
				return;
			}
			looking = true;
			changed = false;
			const rows = stored.value?.rows ?? [];
			const looked = Date.now();
			try {
				await asServer((root) => lookAt(rows, looked, asked, asServer, again, root));
			} catch (error) {
				if (!over && (error as { code?: unknown }).code !== "released")
					console.error("ronsanzone.wake: a look failed; the next one tries again", error);
			} finally {
				looking = false;
			}
			if (changed) return sleep(0);
			const due = (stored.value?.rows ?? []).map(({ routine: { next } }) => next);
			sleep(Math.min(SLEEP(), untilNext(due, looked, Date.now())));
		};
		// A change may bring something due sooner; what a look itself writes comes here too, and finds nothing to do.
		self.on(stored, () => sleep(0));
		self.open(
			async () => sleep(0),
			() => {
				over = true;
				clearTimeout(timer);
			},
		);
	});
}

/**
 * The jobs workers were asked for since this server started: until when each may take, since when it is known to be
 * late, how often asking failed, and whether an answer is awaited now.
 */
type Asked = Map<string, { readonly until: number; late?: number; failed: number; waiting: boolean }>;

/** One look at `rows`; one that fails doesn't hold up the others. */
async function lookAt(
	rows: readonly Row[],
	now: number,
	asked: Asked,
	asServer: AsServer,
	again: (ms: number) => void,
	root: Root,
): Promise<void> {
	const awake = rows.filter(({ routine: { running, next } }) => running !== null || (next !== null && next <= now));
	if (awake.length === 0) return;
	const store = await root.get(Automations, {});
	const workspaces = [...new Set(awake.map(({ workspace }) => workspace))];
	// An archived session is not among them: what comes due there waits until it is back.
	const here = new Set((await (await root.get(Things, {})).factsOf({ rows: workspaces }, root)).map(({ row }) => row));
	for (const { thing, workspace, routine } of awake) {
		if (!here.has(workspace)) continue;
		try {
			// Answers a run it made; one under way may be another by now, so the row is read again.
			if (routine.next !== null && routine.next <= now) await store.due({ thing, id: uuidv7(), now }, root);
			const automation = (await store.read({ thing }, root))?.routine;
			if (automation?.running == null) continue;
			const { running } = automation;
			const { id } = jobOf(automation, running);
			const job = asked.get(id) ?? {
				until: cutOff(automation, running) ?? running.leg + PATIENCE,
				failed: 0,
				waiting: false,
			};
			asked.set(id, job);
			// The worker stops it itself: only one that says nothing for a while after is given up.
			if (now > job.until) job.late ??= now;
			if (job.late !== undefined && now > job.late + GRACE()) {
				job.late = now;
				void asServer((own) => giveUp(thing, workspace, running.id, id, own)).catch((error) => {
					if ((error as { code?: unknown }).code !== "released")
						console.error(`ronsanzone.wake: nobody may have been told that ${thing} was given up`, error);
				});
				continue;
			}
			if (job.waiting) continue;
			job.waiting = true;
			void asServer((own) => follow(thing, workspace, automation, running, own))
				.then(() => asked.delete(id))
				// The worker went away: asked again, under the same id.
				.catch((error) => {
					job.waiting = false;
					if (job.failed++ === 0 && (error as { code?: unknown }).code !== "released")
						console.error(`ronsanzone.wake: job ${id} is asked for again`, error);
					again(Math.min(SLEEP(), AGAIN * 2 ** (job.failed - 1)));
				});
		} catch (error) {
			console.error(`ronsanzone.wake: automation ${thing} waits for the next look`, error);
		}
	}
}

/** Ends run `run` without its worker, which is told to stop its job in case it still listens. */
async function giveUp(thing: AutomationId, workspace: WorkspaceId, run: string, job: string, root: Root) {
	const stopped = root.get(Runner, { session: sessionOf(workspace) }).then((runner) => runner.stop({ id: job }, root));
	await Promise.race([stopped, new Promise((resolve) => setTimeout(resolve, 3_000))]).catch(() => {});
	const said = "Its session didn't answer.";
	const store = await root.get(Automations, {});
	const trouble = await store.end({ thing, id: run, state: "failed", said, now: Date.now() }, root);
	const name = trouble === null ? undefined : await nameIn(workspace, thing, root);
	if (trouble === null || name === undefined) return;
	// As late as its worker comes back.
	await tell(workspace, thing, name, job, trouble, root);
}

/** Has the session say that an automation needs someone: `trouble`, as its run `job` left it. */
async function tell(
	workspace: WorkspaceId,
	thing: AutomationId,
	name: string,
	job: string,
	trouble: Automation,
	root: Root,
) {
	const runner = await root.get(Runner, { session: sessionOf(workspace) });
	const why = trouble.why === "" ? "It ran once and failed" : `Paused: ${trouble.why}`;
	const said = lastLine(trouble.history[0]?.said ?? "");
	await runner.tell({ id: job, automation: thing, name, why, said }, root);
}

/** Has the session's worker do what is under way in `run`, and takes in what it came to. */
async function follow(thing: AutomationId, workspace: WorkspaceId, automation: Automation, run: Run, root: Root) {
	const store = await root.get(Automations, {});
	const name = await nameIn(workspace, thing, root);
	const { id } = run;
	if (name === undefined) {
		// Moved elsewhere or switched off here: it must not wake a session it no longer is in.
		const said = "It is off, or in another place now.";
		await store.end({ thing, id, state: "stopped", said, now: Date.now() }, root);
		return;
	}
	const runner = await root.get(Runner, { session: sessionOf(workspace) });
	const body = run.event === null ? null : await store.body({ id: run.event.id }, root);
	const job = jobFor(thing, name, automation, run, body ?? "");
	// Waking the session takes a while: it may have been stopped or deleted meanwhile.
	const now = (await store.read({ thing }, root))?.routine;
	if (now?.running == null || jobOf(now, now.running).id !== job.id) return;
	await store.began({ thing, id, ...(await runner.start(job, root)) }, root);
	const ended = await patient(run, job, runner.finish(job, root));
	const { state, said, result } = ended;
	const trouble = await store.end(
		{
			thing,
			id,
			state,
			said: said.slice(-KEPT),
			...(result === undefined ? {} : { result: result as CodeResult }),
			now: Date.now(),
		},
		root,
	);
	if (trouble !== null)
		await tell(workspace, thing, name, job.id, trouble, root).catch((error) =>
			console.error(`ronsanzone.wake: nobody was told of ${name}`, error),
		);
	await runner.forget({ id: job.id }, root);
}

const lastLine = (text: string) => (text.trim().split("\n").at(-1) ?? "").slice(0, 300);

/** What `work` comes to; a prompt to the session's own agent, which nothing cuts off, is waited for `PATIENCE` long. */
async function patient<T>(run: Run, job: Job, work: Promise<T>) {
	if (!isOwn(job.action)) return work;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const tooLong = new Promise<{ state: "unfinished"; said: string; result?: undefined }>((resolve) => {
		const left = Math.max(0, run.leg + PATIENCE - Date.now());
		timer = setTimeout(() => resolve({ state: "unfinished", said: "" }), left);
	});
	work.catch(() => {});
	return Promise.race([work, tooLong]).finally(() => clearTimeout(timer));
}

function jobFor(thing: AutomationId, name: string, automation: Automation, run: Run, body: string): Job {
	const { id, action: does } = jobOf(automation, run);
	// What its code hands on is the code's own text: it has read the call.
	const event = run.event === null || run.send !== null ? undefined : { at: run.event.at, data: dataOf(body) };
	const action: Action =
		does.kind === "shell" && event !== undefined ? { ...does, command: withEvent(does.command, body) } : does;
	const woken: Woken | undefined =
		action.kind === "prompt" && isOwn(action)
			? {
					...{ instruction: action.prompt, due: run.due, manual: run.manual, event: run.event !== null },
					late: run.manual ? 0 : lateBy(run),
				}
			: undefined;
	return {
		id,
		automation: thing,
		name,
		action,
		text: action.kind === "prompt" ? wakeText(name, action, automation.trigger, run, event) : "",
		...(woken === undefined ? {} : { entry: woken }),
		input: { state: automation.state, now: run.at, runs: automation.runs, event: event ?? null },
		until: cutOff(automation, run),
	};
}

/** A call's text read where it is JSON; `null`: it brought none. */
function dataOf(body: string): JsonValue {
	if (body.trim() === "") return null;
	try {
		return JSON.parse(body);
	} catch {
		return body;
	}
}

/** The automation's name, while it is in the session and not switched off there. */
async function nameIn(workspace: WorkspaceId, thing: AutomationId, root: Root): Promise<string | undefined> {
	const things = await root.get(ThingsList, { workspace, kind: AutomationKind.name, from: "" });
	try {
		const { rows } = await until(things.list, () => true, root);
		return rows.find((row) => !row.hidden && idOf(AutomationKind, row) === thing)?.name;
	} finally {
		things.release();
	}
}
