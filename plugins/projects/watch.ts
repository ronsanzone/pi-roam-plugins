// The watcher: every few seconds the server looks at each coordinator's workers, takes in what they came to, and sends
// what is due. No model takes part in a look. Everything it sends is stored first and sent under a stored id, which a
// session takes once: a crash anywhere between leads to the same send again, never to a second message or a lost one.
import { createHash } from "node:crypto";
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	type FacetHost,
	idOf,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { RequestOutcomeOf, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { ANSWER_ENTRIES_MAX, SessionControl, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { COORDINATOR_RULES, ownWords, RULES_NAME } from "./brief.ts";
import { BriefEntry, type CoordinatorId, type Outgoing, type Plan, WakeEntry } from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";
import { due, type Facts, isBusy, newsOf, PACE } from "./rules.ts";
import { takeOver } from "./session.ts";
import { Coordinators } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

const ms = (name: string, fallback: number) => Number(process.env[name]) || fallback;
const TICK = () => ms("LOCAL_PROJECTS_TICK_MS", 3_000);
const pace = () => ({
	gather: ms("LOCAL_PROJECTS_GATHER_MS", PACE.gather),
	gap: ms("LOCAL_PROJECTS_GAP_MS", PACE.gap),
	stall: ms("LOCAL_PROJECTS_STALL_MS", PACE.stall),
	check: ms("LOCAL_PROJECTS_CHECK_MS", PACE.check),
});
/** How long a goal changed last may wait on a withdrawn question: the goal tool is between its withdraw and its save. */
const WITHDRAWN = () => ms("LOCAL_PROJECTS_WITHDRAWN_MS", 60_000);
/** How much of a worker's answer the board keeps. */
const KEPT = 2_000;

/** The rules earlier versions gave, by their SHA-256: a coordinator that still has one gets today's. */
const FORMER_RULES = new Set([
	"913fc2393ed009699d5fbe5c214b0a8324bad49d48cd91345f38202d8967417b",
	"79969db97119809d121064e9d257279ad2d63eead1d6c7e2f1da2ab5dc63be9c",
	"1114991e8cfbe59615eada519445b7c192fe1304dc9f9001c786e50134c590d0",
	// 0.3.1's.
	"5a3eeb919bae7fa910af3c5ce185fc7fee0b5643d63d9bb4c5057c27559b3d97",
	// 0.5.0's.
	"7fdec7ea56fc3d2c87a7570828b117a649dcc557d043007b061cd4f971ab2153",
	// 0.6.0's.
	"98223882e3bdf78ba5b451225ecb640e2daf3cc69c999f5a12c719aa8bd74db1",
]);

/** Gives `session` today's rules where it has a former version's word for word; a person's own edits stay. */
async function renewRules(session: SessionId, root: Root): Promise<void> {
	const workspace = session as string as WorkspaceId;
	const things = await root.get(ThingsList, { workspace, kind: InstructionsKind.name, from: "" });
	const listed = await things.list.watch(root);
	const row = listed.value.rows.find((each) => each.name === RULES_NAME);
	await listed.stop();
	const thing = row && idOf(InstructionsKind, row);
	if (thing === undefined) return;
	const rules = withTicks(await root.get(InstructionsKind.contract, { workspace, thing }), "edit");
	if (rules === undefined) return;
	const text = await until(rules.text, () => true, root);
	if (FORMER_RULES.has(createHash("sha256").update(text).digest("hex")))
		await rules.set({ text: COORDINATOR_RULES }, root);
}

/**
 * Looks at the rules of coordinator session `session` once per server: written down in `renewed` once `renew` is done.
 * A renewal that fails is said in the log and tried again at the next look; it never ends the look, whose workers are
 * looked at whatever became of the rules.
 */
export async function renewOnce(
	session: SessionId,
	renewed: Set<SessionId>,
	renew: () => Promise<void>,
): Promise<void> {
	if (renewed.has(session)) return;
	try {
		await renew();
		renewed.add(session);
	} catch (error) {
		console.error(
			`ronsanzone.projects: the rules of coordinator session ${session} could not be looked at; the next look tries again`,
			error,
		);
	}
}

export function serveWatch(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, projectsPlugin.id("watch"), (self) => {
		const runtime = self.registry(ServerRuntime);
		let looking = false;
		/** The coordinators whose rules this server looked at. */
		const renewed = new Set<SessionId>();
		let ended = false;
		const look = async () => {
			if (looking) return;
			looking = true;
			try {
				await runtime.value.host.root((root) => lookOnce(root as Root, renewed), BACKGROUND_CONTEXT);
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
async function lookOnce(root: Root, renewed: Set<SessionId>): Promise<void> {
	const store = await root.get(Coordinators, {});
	const rows = await store.all({}, root);
	for (const { thing, workspace, board } of rows) {
		try {
			await lookAt(thing, workspace, board, renewed, root);
		} catch (error) {
			console.error(`ronsanzone.projects: coordinator ${thing} waits for the next look`, error);
		}
	}
}

async function lookAt(
	thing: CoordinatorId,
	workspace: WorkspaceId,
	board: Plan,
	renewed: Set<SessionId>,
	root: Root,
): Promise<void> {
	if (board.coordinator === null) return;
	const store = await root.get(Coordinators, {});
	const sessions = [board.coordinator, ...board.workers.map(({ session }) => session)];
	const facts = await factsOf(sessions, root);
	// One known to be deleted stays so: not asked after again.
	const deleted = new Set<string>(
		board.workers.filter(({ away }) => away === "deleted").map(({ session }) => session),
	);
	const lost = await lostOf(
		sessions.filter((session) => !facts.has(session) && !deleted.has(session)),
		root,
	);
	// The coordinator's own session deleted: another takes over, and the next look goes on with that one.
	// Archived, it is the person's to restore: the workers are looked at, and their news waits for it.
	const gone = lost.get(board.coordinator) === "deleted";
	if (gone) {
		const taken = await takeOver(thing, workspace, board, root).then(
			() => true,
			(error: unknown) => {
				console.error(`ronsanzone.projects: coordinator ${thing} has no session, and none could be made`, error);
				return false;
			},
		);
		if (taken) return;
		// No session could be made (the next look tries again). The workers are looked at all the same, so that what they
		// come to is kept and their places are right; nothing is sent in the name of a session that is gone.
	}
	// Its rules are looked at once per server, and only where the session is there: a deleted one has none to read,
	// the one made in its place is looked at in the next look, an archived one once a person restored it.
	const lead = board.coordinator;
	if (facts.has(lead)) await renewOnce(lead, renewed, () => renewRules(lead, root));
	const lookAtWorker = async (worker: Plan["workers"][number], from: SessionId) => {
		const now = facts.get(worker.session);
		if (now === undefined) {
			// Archived or deleted: it is let go, and the coordinator told once where that matters. Nothing reaches it meanwhile.
			const away = lost.get(worker.session);
			if (away !== undefined && away !== worker.away)
				await store.away({ thing, session: worker.session, away, now: Date.now() }, root);
			return;
		}
		// Restored: a worker again, and what waited for it goes out below.
		if (worker.away !== null) await store.back({ thing, session: worker.session, now: Date.now() }, root);
		const seenFacts = { run: now.run, busy: now.busy, answeredAt: now.answeredAt, touchedAt: now.touchedAt };
		const happened = newsOf(worker.seen, now);
		const read = happened?.answered ? await answersOf(worker.session, root) : undefined;
		// Seen at work, yet at rest once its answers were read: the next look sees how it rests, and takes it in whole.
		if (happened !== undefined && !(happened.working && read?.state === "idle")) {
			await store.takeNews(
				{
					thing,
					session: worker.session,
					facts: seenFacts,
					answers: (read?.answers ?? [])
						.filter(({ at }) => at > worker.seen.answered)
						// Whose message it answers: a person's own to the worker, or anyone else's (the coordinator's, as a rule).
						.map(({ at, text, author }) => ({
							at,
							said: text.slice(0, KEPT),
							person: author?.kind === "person",
						})),
					reason: now.reason ?? "",
					now: Date.now(),
				},
				root,
			);
		}
		// At work on a run nobody here handed it (a person wrote to it): it counts as any worker at work, and what the
		// coordinator sees says so. Its news comes as any worker's.
		if (!worker.awaiting && isBusy(now))
			await store.atWork({ thing, session: worker.session, now: Date.now() }, root);
		// Seen at work before and at rest now, with nothing new to tell: its place is free again. (With news, taking it
		// in has done that.)
		else if (worker.awaiting && !worker.handed && !isBusy(now) && happened === undefined)
			await store.atRest({ thing, session: worker.session, facts: seenFacts }, root);
		if (gone) return;
		const goal = board.goals.find(({ id }) => id === worker.goal)?.title ?? null;
		await deliver(thing, worker.session, from, worker.outgoing, goal, root);
	};
	for (const worker of board.workers) {
		// One that can't be reached doesn't keep the others' news from the coordinator.
		await lookAtWorker(worker, board.coordinator).catch((error: unknown) =>
			console.error(`ronsanzone.projects: worker ${worker.session} waits for the next look`, error),
		);
	}
	for (const { id, state, request, updatedAt } of board.goals) {
		if (state !== "waiting" || request === "") continue;
		const asked = await root.get(RequestOutcomeOf, { request: request as RequestId });
		const outcome = await until(asked.outcome, () => true, root).finally(() => asked.release());
		if (outcome.kind === "open") continue;
		const withdrawn = outcome.kind === "closed" && outcome.why === "withdrawn";
		// Withdrawn a moment ago: the goal tool takes the old card back just before it saves the new one. Left alone
		// meanwhile; one still withdrawn after that was taken back for good (Pi's own withdraw, or a tool call that
		// stopped half way), and would wait for ever on a question nobody sees.
		if (withdrawn && Date.now() - updatedAt < WITHDRAWN()) continue;
		// A question the person answered or declined: the goal is the coordinator's again (Pi brings it their words).
		if (outcome.kind === "resolved" || outcome.kind === "declined")
			await store.saveGoal({ thing, goal: { id, state: "active" }, now: Date.now() }, root);
		// Withdrawn, expired, or gone with the session that asked: nobody answered, and the coordinator is to ask again.
		else await store.unanswered({ thing, id, now: Date.now(), why: withdrawn ? "withdrawn" : "unanswered" }, root);
	}
	const own = facts.get(board.coordinator);
	if (own === undefined) return;
	const latest = (await store.read({ thing }, root))?.board;
	if (latest === undefined) return;
	// One left from a send that never answered goes first, under its own id.
	if (latest.batch === null && !due(latest, own, Date.now(), pace())) return;
	const batch = await store.batch({ thing, id: uuidv7(), now: Date.now(), pace: pace() }, root);
	if (batch === null) return;
	await send(board.coordinator, batch, { kind: "plugin", plugin: projectsPlugin.name, name: "Workers" }, root, {
		kind: WakeEntry.kind,
		data: batch.wake,
	});
	await store.batchSent({ thing, id: batch.id }, root);
}

/** What a brief's id starts with. */
export const BRIEF = "brief:";

/** Sends worker `session` what waits for it, in order, as the coordinator's agent. */
export async function deliver(
	thing: CoordinatorId,
	session: SessionId,
	from: SessionId,
	outgoing: readonly Outgoing[],
	/** The title of the goal it works on. */
	goal: string | null,
	root: Root,
): Promise<void> {
	const store = await root.get(Coordinators, {});
	for (const message of outgoing) {
		const entry = message.id.startsWith(BRIEF)
			? { kind: BriefEntry.kind, data: { brief: ownWords(message.text), goal } }
			: undefined;
		// Into the turn under way: a change of plan that waits for its end comes after the work it was to change.
		await send(session, message, { kind: "agent", session: from, name: "Coordinator" }, root, entry, "steer");
		await store.sent({ thing, session, id: message.id }, root);
	}
}

type Sent = Parameters<Awaited<ReturnType<typeof control>>["send"]>[0];
const control = (session: SessionId, root: Root) => root.get(SessionControl, { session });

/** The most characters a session takes for a `requestId`. */
const ID_MAX = 200;
/** What `id` is sent as: itself, or its hash when it is too long, as a tell's holds its whole message. */
const requestIdOf = (id: string) =>
	id.length <= ID_MAX ? id : `sha256:${createHash("sha256").update(id).digest("hex")}`;

/** Sends a stored message under its id; `entry`: how the transcript draws it. */
export async function send(
	session: SessionId,
	{ id, text }: Outgoing,
	author: Sent["author"],
	root: Root,
	entry?: Sent["entry"],
	whenBusy: Sent["whenBusy"] = "followUp",
): Promise<void> {
	await (await control(session, root)).send(
		{ text, author, requestId: requestIdOf(id), whenBusy, ...(entry === undefined ? {} : { entry }) },
		root,
	);
}

/**
 * The answers of `session` as far back as a session lets them be read, oldest first, and whether it works now: both as
 * of one moment.
 */
export async function answersOf(session: SessionId, root: Root) {
	return (await control(session, root)).answer({ entries: ANSWER_ENTRIES_MAX }, root);
}

/**
 * What became of those of `sessions` the World has no facts of: archived, which a person may undo, or deleted. The
 * things store is asked, so one that only can't be read now fails the look and is not let go; one that is there after
 * all is left out.
 */
async function lostOf(
	sessions: readonly SessionId[],
	root: Root,
): Promise<ReadonlyMap<string, "archived" | "deleted">> {
	if (sessions.length === 0) return new Map();
	const things = await root.get(Things, {});
	const found = await things.archivedOf(
		{ workspaces: sessions as readonly string[] as readonly WorkspaceId[] as WorkspaceId[] },
		root,
	);
	return new Map(
		sessions.flatMap((session): (readonly [string, "archived" | "deleted"])[] => {
			const line = found.find(({ workspace }) => (workspace as string) === session);
			return line === undefined ? [[session, "deleted"]] : line.archived ? [[session, "archived"]] : [];
		}),
	);
}

/** The run facts of those of `sessions` that are there: an archived or a deleted one has none. */
export async function factsOf(sessions: readonly SessionId[], root: Root): Promise<ReadonlyMap<string, Facts>> {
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
