// The outbox: a notification is stored before it is sent, tried at once when it is due and again after a failure, also
// after a restart. No model takes part.
import { createHash } from "node:crypto";
import {
	BACKGROUND_CONTEXT,
	contribute,
	type FacetHost,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { type Ask, ChannelKind, type Notice, type ProviderName } from "./contract.ts";
import { type Line, Lines } from "./lines-store.ts";
import { Notices } from "./notices-store.ts";
import { reachPlugin } from "./plugin.ts";
import { type Message, type Outcome, type Root, type Sent, wordsOf } from "./provider.ts";
import { PROVIDERS } from "./providers.ts";
import { dueAt, orderOf, triedAt, worstOf } from "./rules.ts";

const TICK = () => Number(process.env.RONSANZONE_REACH_TICK_MS) || 10_000;

/** The ways set up for `session`: those of its own place and of the places above it, the nearest first. */
export async function linesAt(session: SessionId, root: Root): Promise<readonly Line[]> {
	const lines = await (await root.get(Lines, {})).all({}, root);
	if (lines.length === 0) return [];
	const workspace = session as string as WorkspaceId;
	const things = await root.get(ThingsList, { workspace, kind: ChannelKind.name, from: "" });
	try {
		const { rows } = await until(things.list, () => true, root);
		return rows
			.filter((row) => !row.hidden)
			.flatMap((row) => lines.filter(({ thing }) => thing === idOf(ChannelKind, row)))
			.reverse();
	} finally {
		things.release();
	}
}

/** Sends `message` by the first of `order` that takes it. */
export async function deliver(
	message: Message,
	root: Root,
	order: readonly (ProviderName | "push")[] = orderOf(message.ask),
): Promise<{ readonly outcome: Outcome; readonly by: string }> {
	const lines = await linesAt(message.session, root);
	const outcomes: Outcome[] = [];
	for (const name of order) {
		const line = lines.find(({ channel }) => channel.provider === name);
		if (name !== "push" && line === undefined) continue;
		const { outcome, pending, problem }: Sent = await PROVIDERS[name]
			.send(message, line, root)
			.catch((error: unknown) => ({ outcome: "again", problem: wordsOf(error) }));
		if (line !== undefined) {
			const asked = pending === undefined ? {} : { pending };
			const store = await root.get(Lines, {});
			await store.sent({ thing: line.thing, problem: problem ?? "", now: Date.now(), ...asked }, root);
		}
		if (outcome === "sent") return { outcome, by: name };
		outcomes.push(outcome);
	}
	return { outcome: worstOf(outcomes), by: "" };
}

/** Tries `notice` once; as it is after it, and by what it went. */
async function attempt(notice: Notice, ask: Ask, root: Root): Promise<{ notice: Notice; by: string }> {
	const { outcome, by } = await deliver({ ...notice, ask }, root);
	const after = triedAt(notice, outcome, Date.now());
	await (await root.get(Notices, {})).put(after, root);
	return { notice: after, by };
}

/** Stores a message and sends it once it is due; `null`: its session said too much this hour. */
export async function tell(message: Message, root: Root): Promise<{ notice: Notice; by: string } | null> {
	const { id, session, title, text, urgency, ask } = message;
	const store = await root.get(Notices, {});
	const now = Date.now();
	const notice: Notice = {
		id: createHash("sha256").update(`${session}:${id}`).digest("base64url").slice(0, 32),
		session,
		title,
		text,
		urgency,
		state: "waiting",
		at: now,
		due: dueAt(urgency, now, await store.quiet({}, root)),
		tries: 0,
		sent: null,
	};
	const kept = await store.add({ notice, ask }, root);
	if (kept === null) return null;
	// Known already, or for later: nothing to send now. A failure here is the outbox's to try again.
	if (kept.state !== "waiting" || kept.due > now || kept.at !== now) return { notice: kept, by: "" };
	return attempt(kept, ask, root).catch(() => ({ notice: kept, by: "" }));
}

export function serveOutbox(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, reachPlugin.id("outbox"), (self) => {
		const runtime = self.registry(ServerRuntime);
		let looking = false;
		let over = false;
		const look = async () => {
			if (looking) return;
			looking = true;
			try {
				await runtime.value.host.root(async (root) => {
					const waiting = await (await root.get(Notices, {})).waiting({}, root);
					for (const { notice, ask } of waiting)
						if (notice.due <= Date.now()) await attempt(notice, ask, root as Root);
				}, BACKGROUND_CONTEXT);
			} catch (error) {
				if (!over && (error as { code?: unknown }).code !== "released")
					console.error("ronsanzone.reach: a look at the outbox failed; the next one tries again", error);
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
