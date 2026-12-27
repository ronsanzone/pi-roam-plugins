// The clock: every few seconds the server looks at every automation, starts what is due and follows what runs. No model
// takes part in a look. A run is stored before it is asked for, and the session's worker does an id once: a crash
// anywhere leads to asking again, never to a second run or a lost one.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	idOf,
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
	type Automation,
	type CodeResult,
	type RoutineId,
	RoutineKind,
	type Run,
	type Woken,
} from "./contract.ts";
import { type Job, Runner } from "./own.ts";
import { wakePlugin } from "./plugin.ts";
import { lateBy, PATIENCE, wakeText } from "./rules.ts";
import { Routines } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;
/** Runs work as the server, outlasting the call that asked for it. */
type AsServer = <T>(work: (root: Root) => Promise<T>) => Promise<T>;

const TICK = () => Number(process.env.RONSANZONE_WAKE_TICK_MS) || 5_000;
/** How much of what a run said is kept. */
const KEPT = 4_000;

export function serveClock(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, wakePlugin.id("clock"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const asServer: AsServer = (work) => runtime.value.host.root((root) => work(root as Root), BACKGROUND_CONTEXT);
		/** The jobs a worker was asked for and hasn't answered yet. */
		const asked = new Set<string>();
		let looking = false;
		let over = false;
		const look = async () => {
			if (looking) return;
			looking = true;
			try {
				await asServer((root) => lookOnce(asked, asServer, root));
			} catch (error) {
				if (!over && (error as { code?: unknown }).code !== "released")
					console.error("ronsanzone.wake: a look failed; the next one tries again", error);
			} finally {
				looking = false;
			}
		};
		self.open(
			async () => setInterval(() => void look(), TICK()),
			(timer) => {
				over = true;
				clearInterval(timer);
			},
		);
	});
}

/** One look at every automation; one that fails doesn't hold up the others. */
async function lookOnce(asked: Set<string>, asServer: AsServer, root: Root): Promise<void> {
	const rows = await (await root.get(Routines, {})).all({}, root);
	if (rows.length === 0) return;
	const workspaces = [...new Set(rows.map(({ workspace }) => workspace))];
	// An archived session is not among them: what comes due there waits until it is back.
	const here = new Set((await (await root.get(Things, {})).factsOf({ rows: workspaces }, root)).map(({ row }) => row));
	for (const { thing, workspace, routine } of rows) {
		try {
			await lookAt(thing, workspace, routine, here.has(workspace), asked, asServer, root);
		} catch (error) {
			console.error(`ronsanzone.wake: automation ${thing} waits for the next look`, error);
		}
	}
}

async function lookAt(
	thing: RoutineId,
	workspace: WorkspaceId,
	automation: Automation,
	here: boolean,
	asked: Set<string>,
	asServer: AsServer,
	root: Root,
): Promise<void> {
	const store = await root.get(Routines, {});
	const now = Date.now();
	let { running } = automation;
	if (running !== null && now - running.at > PATIENCE) {
		const { id, conversation } = running;
		await store.end({ thing, id, state: "unfinished", said: "", conversation, now }, root);
		return;
	}
	if (!here) return;
	if (!automation.paused && automation.next !== null && automation.next <= now)
		running = (await store.due({ thing, id: uuidv7(), now }, root)) ?? running;
	if (running === null) return;
	const run = running;
	const job = jobId(run);
	if (asked.has(job)) return;
	asked.add(job);
	void asServer((own) => follow(thing, workspace, automation, run, own))
		// The worker went away: the next look asks again, under the same id.
		.catch((error) => console.error(`ronsanzone.wake: run ${job} is asked for again`, error))
		.finally(() => asked.delete(job));
}

/** A run's id with its worker; the prompt its code handed on is a job of its own. */
const jobId = ({ id, send }: Run) => (send === null ? id : `${id}:send`);

/** Has the session's worker do `run`, and takes in what it came to. */
async function follow(thing: RoutineId, workspace: WorkspaceId, automation: Automation, run: Run, root: Root) {
	const store = await root.get(Routines, {});
	const name = await nameIn(workspace, thing, root);
	if (name === undefined) {
		// Moved elsewhere or switched off here: it must not wake a session it no longer is in.
		const said = "It is off, or in another place now.";
		await store.end({ thing, id: run.id, state: "stopped", said, conversation: null, now: Date.now() }, root);
		return;
	}
	const runner = await root.get(Runner, { session: sessionOf(workspace) });
	const { result, ...ended } = await runner.run(jobOf(thing, name, automation, run), root);
	await store.end(
		{
			thing,
			id: run.id,
			...ended,
			said: ended.said.slice(-KEPT),
			...(result === undefined ? {} : { result: result as CodeResult }),
			now: Date.now(),
		},
		root,
	);
}

function jobOf(thing: RoutineId, name: string, automation: Automation, run: Run): Job {
	const { send } = run;
	const action: Action = send === null ? automation.action : { kind: "prompt", ...send };
	const { trigger, state, runs, timeout } = automation;
	const woken: Woken | undefined =
		action.kind === "prompt" && action.to.kind === "session"
			? { instruction: action.prompt, due: run.due, late: run.manual ? 0 : lateBy(run), manual: run.manual }
			: undefined;
	return {
		id: jobId(run),
		automation: thing,
		name,
		action,
		text: action.kind === "prompt" ? wakeText(name, action, trigger, run) : "",
		...(woken === undefined ? {} : { entry: woken }),
		input: { state: state, now: run.at, runs },
		until: timeout === null ? null : run.at + timeout * 1000,
	};
}

/** The automation's name, while it is in the session and not switched off there. */
async function nameIn(workspace: WorkspaceId, thing: RoutineId, root: Root): Promise<string | undefined> {
	const things = await root.get(ThingsList, { workspace, kind: RoutineKind.name, from: "" });
	try {
		const { rows } = await until(things.list, () => true, root);
		return rows.find((row) => !row.hidden && idOf(RoutineKind, row) === thing)?.name;
	} finally {
		things.release();
	}
}
