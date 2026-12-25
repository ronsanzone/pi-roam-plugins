// The watcher: every few seconds the server looks at each coordinator's workers, takes in what they came to, and sends
// what is due. No model takes part in a look. Everything it sends is stored first and sent under a stored id, which a
// session takes once: a crash anywhere between leads to the same send again, never to a second message or a lost one.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	type SessionId,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { Board, CoordinatorId, Outgoing } from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";
import { due, type Facts, newsOf, PACE } from "./rules.ts";
import { Coordinators } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

const ms = (name: string, fallback: number) => Number(process.env[name]) || fallback;
const TICK = () => ms("LOCAL_PROJECTS_TICK_MS", 3_000);
const pace = () => ({
	gather: ms("LOCAL_PROJECTS_GATHER_MS", PACE.gather),
	gap: ms("LOCAL_PROJECTS_GAP_MS", PACE.gap),
});
/** How much of a worker's answer the board keeps. */
const KEPT = 2_000;

export function serveWatch(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, projectsPlugin.id("watch"), (self) => {
		const runtime = self.registry(ServerRuntime);
		let looking = false;
		let ended = false;
		const look = async () => {
			if (looking) return;
			looking = true;
			try {
				await runtime.value.host.root((root) => lookOnce(root as Root), BACKGROUND_CONTEXT);
			} catch (error) {
				if (!ended && (error as { code?: unknown }).code !== "released")
					console.error("ronsanzone.projects: a look failed; the next one tries again", error);
			} finally {
				looking = false;
			}
		};
		self.open(
			async () => setInterval(() => void look(), TICK()),
			(timer) => {
				ended = true;
				clearInterval(timer);
			},
		);
	});
}

/** One look at every coordinator; one that fails doesn't hold up the others. */
export async function lookOnce(root: Root): Promise<void> {
	const store = await root.get(Coordinators, {});
	const rows = await store.all({}, root);
	for (const { thing, board } of rows) {
		try {
			await lookAt(thing, board, root);
		} catch (error) {
			console.error(`ronsanzone.projects: coordinator ${thing} waits for the next look`, error);
		}
	}
}

async function lookAt(thing: CoordinatorId, board: Board, root: Root): Promise<void> {
	if (board.coordinator === null) return;
	const store = await root.get(Coordinators, {});
	const facts = await factsOf([board.coordinator, ...board.workers.map(({ session }) => session)], root);
	for (const worker of board.workers) {
		// Archived, or gone: nothing to say, and nothing reaches it until it is back.
		const now = facts.get(worker.session);
		if (now === undefined) continue;
		if (newsOf(worker.seen, now) !== undefined) {
			const said = now.run === "idle" ? await lastAnswer(worker.session, root) : (now.reason ?? "");
			await store.takeNews(
				{
					thing,
					session: worker.session,
					facts: { run: now.run, busy: now.busy, answeredAt: now.answeredAt, touchedAt: now.touchedAt },
					said: said.slice(0, KEPT),
					now: Date.now(),
				},
				root,
			);
		}
		await deliver(thing, worker.session, board.coordinator, worker.outgoing, root);
	}
	const own = facts.get(board.coordinator);
	if (own === undefined) return;
	const latest = (await store.read({ thing }, root))?.board;
	if (latest === undefined) return;
	// One left from a send that never answered goes first, under its own id.
	if (latest.batch === null && !due(latest, own, Date.now(), pace())) return;
	const batch = await store.batch({ thing, id: uuidv7(), now: Date.now() }, root);
	if (batch === null) return;
	await send(board.coordinator, batch, { kind: "plugin", plugin: projectsPlugin.name, name: "Worker news" }, root);
	await store.batchSent({ thing, id: batch.id }, root);
}

/** Sends worker `session` what waits for it, in order, as the coordinator's agent. */
export async function deliver(
	thing: CoordinatorId,
	session: SessionId,
	from: SessionId,
	outgoing: readonly Outgoing[],
	root: Root,
): Promise<void> {
	const store = await root.get(Coordinators, {});
	for (const message of outgoing) {
		await send(session, message, { kind: "agent", session: from, name: "Coordinator" }, root);
		await store.sent({ thing, session, id: message.id }, root);
	}
}

type Author = Parameters<Awaited<ReturnType<typeof control>>["send"]>[0]["author"];
const control = (session: SessionId, root: Root) => root.get(SessionControl, { session });

async function send(session: SessionId, { id, text }: Outgoing, author: Author, root: Root): Promise<void> {
	await (await control(session, root)).send({ text, author, requestId: id, whenBusy: "followUp" }, root);
}

export async function lastAnswer(session: SessionId, root: Root): Promise<string> {
	const { answers } = await (await control(session, root)).answer({ entries: 20 }, root);
	return answers.at(-1)?.text ?? "";
}

async function factsOf(sessions: readonly SessionId[], root: Root): Promise<ReadonlyMap<string, Facts>> {
	const things = await root.get(Things, {});
	const found = await things.factsOf(
		{ rows: sessions as readonly string[] as readonly WorkspaceId[] as WorkspaceId[] },
		root,
	);
	return new Map(
		found.map(({ row, touchedAt, summary }): readonly [string, Facts] => {
			const known = summary as SessionSummary | null;
			// Never ran: it has said nothing yet.
			if (known === null) return [row, { run: "idle", busy: 0, answeredAt: 0, touchedAt }];
			const { run, reason, busy, answeredAt } = known;
			return [row, { run, reason, busy, answeredAt, touchedAt }];
		}),
	);
}
