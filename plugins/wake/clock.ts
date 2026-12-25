// The clock: every few seconds the server looks at every routine, starts what is due and follows what runs. No model takes
// part in a look. A run is stored before it is sent and sent under its id, which a session takes once: a crash anywhere
// between leads to the same send again, never to a second run or a lost one.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { type Routine, type RoutineId, RoutineKind, type Run, type Woken, WokenEntry } from "./contract.ts";
import { wakePlugin } from "./plugin.ts";
import { endOf, type Facts, lateBy, wakeText } from "./rules.ts";
import { Routines } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

const TICK = () => Number(process.env.RONSANZONE_WAKE_TICK_MS) || 5_000;
/** How much of an answer a run keeps. */
const KEPT = 1_000;

export function serveClock(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, wakePlugin.id("clock"), (self) => {
		const runtime = self.registry(ServerRuntime);
		let looking = false;
		let over = false;
		const look = async () => {
			if (looking) return;
			looking = true;
			try {
				await runtime.value.host.root((root) => lookOnce(root as Root), BACKGROUND_CONTEXT);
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

/** One look at every routine; one that fails doesn't hold up the others. */
async function lookOnce(root: Root): Promise<void> {
	const rows = await (await root.get(Routines, {})).all({}, root);
	if (rows.length === 0) return;
	const facts = await factsOf([...new Set(rows.map(({ workspace }) => workspace))], root);
	for (const { thing, workspace, routine } of rows) {
		try {
			await lookAt(thing, workspace, routine, facts.get(workspace), root);
		} catch (error) {
			console.error(`ronsanzone.wake: routine ${thing} waits for the next look`, error);
		}
	}
}

async function lookAt(
	thing: RoutineId,
	workspace: WorkspaceId,
	routine: Routine,
	facts: Facts | undefined,
	root: Root,
): Promise<void> {
	const store = await root.get(Routines, {});
	const { running } = routine;
	const now = Date.now();
	if (running !== null) {
		const end = endOf(running, facts, now);
		if (end !== undefined) {
			const said = end === "done" ? await lastAnswer(sessionOf(workspace), root) : (facts?.reason ?? "");
			await store.end({ thing, id: running.id, state: end, said: said.slice(0, KEPT), now }, root);
		} else if (running.state === "sending" && facts !== undefined) {
			await send(thing, workspace, routine, running, root);
		}
	}
	// An archived session has no facts: what comes due waits until it is back.
	if (facts === undefined || routine.paused || routine.next === null || routine.next > now) return;
	const run = await store.due({ thing, id: uuidv7(), now }, root);
	if (run !== null) await send(thing, workspace, routine, run, root);
}

/** Puts `run` in front of the session's agent; again under the same id, it places nothing. */
export async function send(
	thing: RoutineId,
	workspace: WorkspaceId,
	routine: Routine,
	run: Run,
	root: Root,
): Promise<void> {
	const name = await nameIn(workspace, thing, root);
	const store = await root.get(Routines, {});
	if (name === undefined) {
		// Moved elsewhere or switched off here: it must not wake a session it no longer is in.
		await store.end(
			{ thing, id: run.id, state: "stopped", said: "It is off, or in another place now.", now: Date.now() },
			root,
		);
		return;
	}
	const woken: Woken = {
		instruction: routine.instruction,
		due: run.due,
		late: run.manual ? 0 : lateBy(run),
		manual: run.manual,
	};
	await (await root.get(SessionControl, { session: sessionOf(workspace) })).send(
		{
			text: wakeText(name, routine, run),
			author: { kind: "plugin", plugin: wakePlugin.name, name },
			requestId: run.id,
			whenBusy: "followUp",
			entry: { kind: WokenEntry.kind, data: woken },
		},
		root,
	);
	await store.sent({ thing, id: run.id, now: Date.now() }, root);
}

/** The routine's name, while it is in the session and not switched off there. */
async function nameIn(workspace: WorkspaceId, thing: RoutineId, root: Root): Promise<string | undefined> {
	const things = await root.get(ThingsList, { workspace, kind: RoutineKind.name, from: "" });
	try {
		const { rows } = await until(things.list, () => true, root);
		return rows.find((row) => !row.hidden && idOf(RoutineKind, row) === thing)?.name;
	} finally {
		things.release();
	}
}

async function lastAnswer(session: SessionId, root: Root): Promise<string> {
	const { answers } = await (await root.get(SessionControl, { session })).answer({ entries: 20 }, root);
	return answers.at(-1)?.text ?? "";
}

async function factsOf(workspaces: readonly WorkspaceId[], root: Root): Promise<ReadonlyMap<WorkspaceId, Facts>> {
	const found = await (await root.get(Things, {})).factsOf({ rows: [...workspaces] }, root);
	return new Map(
		found.map(({ row, summary }): readonly [WorkspaceId, Facts] => {
			const known = summary as SessionSummary | null;
			// Never ran: it has said nothing yet.
			if (known === null) return [row as WorkspaceId, { run: "idle", busy: 0, answeredAt: 0 }];
			const { run, reason, busy, answeredAt } = known;
			return [row as WorkspaceId, { run, reason, busy, answeredAt }];
		}),
	);
}
