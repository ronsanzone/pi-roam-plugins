// The inbox: every few seconds the server asks each way that can be answered on what came in, puts it before the
// session it is for, as the person's own message, and sends the session's answer back. No model takes part.
import { createHash } from "node:crypto";
import {
	BACKGROUND_CONTEXT,
	contribute,
	type FacetHost,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { LABELS, ON_IT } from "./contract.ts";
import { endImsg } from "./imsg.ts";
import { type Line, Lines } from "./lines-store.ts";
import { deliver, linesAt, tell } from "./outbox.ts";
import { reachPlugin } from "./plugin.ts";
import { type Root, wordsOf } from "./provider.ts";
import { PROVIDERS } from "./providers.ts";
import { isOnItDue, type OnIt, onItAfter } from "./rules.ts";

const TICK = () => Number(process.env.RONSANZONE_REACH_TICK_MS) || 2_000;
/** After a failure a way is left alone for this long. */
const REST = 60_000;
/** A session that failed this long after the last message did so on it. */
const SETTLE = 5_000;
/** An answer within this needs no word before it that it is coming. */
const ON_IT_AFTER = () => Number(process.env.RONSANZONE_REACH_ON_IT_MS) || 3_000;
/** Each session's. Not kept: after a restart the answer alone comes. */
const onIt = new Map<string, OnIt>();
const onItKey = ({ thing }: Line, session: SessionId) => `${thing}:${session}`;

export function serveInbox(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, reachPlugin.id("inbox"), (self) => {
		const runtime = self.registry(ServerRuntime);
		/** When each is looked at next. */
		const next = new Map<string, number>();
		let looking = false;
		let over = false;
		const look = async () => {
			if (looking) return;
			looking = true;
			try {
				await runtime.value.host.root(async (ctx) => {
					const root = ctx as Root;
					for (const line of await (await root.get(Lines, {})).all({}, root)) {
						if (over || line.channel.provider === null || (next.get(line.thing) ?? 0) > Date.now()) continue;
						try {
							next.set(
								line.thing,
								Date.now() + Math.min(PROVIDERS[line.channel.provider].every ?? 0, TICK() * 5),
							);
							await lookAt(line, root);
						} catch (error) {
							next.set(line.thing, Date.now() + REST);
							await (await root.get(Lines, {})).failed({ thing: line.thing, problem: wordsOf(error) }, root);
						}
					}
				}, BACKGROUND_CONTEXT);
			} catch (error) {
				if (!over && (error as { code?: unknown }).code !== "released")
					console.error("ronsanzone.reach: a look at the inbox failed; the next one tries again", error);
			} finally {
				looking = false;
			}
		};
		self.open(
			async () => setInterval(() => void look(), TICK()),
			(timer) => {
				over = true;
				clearInterval(timer);
				endImsg();
			},
		);
	});
}

async function lookAt(line: Line, root: Root): Promise<void> {
	const { provider } = line.channel;
	const { thing, person } = line;
	if (provider === null || person === null) return;
	const store = await root.get(Lines, {});
	const reached = new Set<SessionId>();
	const got = await PROVIDERS[provider].receive?.(line, root);
	if (got !== undefined) {
		const since = Date.now();
		// From before a message goes on: its answer may be there before the next line runs.
		let last = since;
		for (const { id, session, text } of got.messages) {
			// Moved away, or switched off there: what comes in is for nobody.
			if (!(await linesAt(session, root)).some((each) => each.thing === thing)) continue;
			last = Date.now();
			await (await root.get(SessionControl, { session })).send(
				{
					text: `[${LABELS[provider]}] ${text}`,
					author: { kind: "person", ...person },
					// Taken once: a crash before the next line leads to the same send again.
					requestId: `reach:${createHash("sha256").update(id).digest("hex")}`,
					whenBusy: "steer",
				},
				root,
			);
			reached.add(session);
			const key = onItKey(line, session);
			if (provider === "texts") onIt.set(key, onItAfter(onIt.get(key), last, ON_IT_AFTER()));
		}
		await store.took(
			{
				thing,
				sessions: [...reached],
				settled: [...(got.settled ?? [])],
				cursor: got.cursor ?? line.cursor,
				since: since - 1,
				last: last - 1,
				now: Date.now(),
			},
			root,
		);
	}
	// What `line` owes is from before these came: their sessions wait for the next look, or an answer to an earlier text
	// would count as theirs.
	for (const owed of line.owed) if (!reached.has(owed.session)) await answer(line, owed, root);
}

/** Sends back what the session answered since the person wrote to it from outside. */
async function answer(line: Line, { session, since, last }: Line["owed"][number], root: Root): Promise<void> {
	const { provider } = line.channel;
	if (provider === null) return;
	const { thing } = line;
	const key = onItKey(line, session);
	const store = await root.get(Lines, {});
	const { answers } = await (await root.get(SessionControl, { session })).answer({ entries: 50 }, root);
	const back = async (text: string, at: number) => {
		const message = { id: `answer:${session}:${at}`, session, title: "", text, urgency: "now", ask: "none" } as const;
		if (provider === "texts" && (await deliver(message, root, ["texts"])).outcome === "sent") return;
		// After an answer on Hark, or when a text couldn't go: as any other message, and so never by Hark.
		await tell({ ...message, title: "Your answer", text: text.length > 500 ? `${text.slice(0, 499)}…` : text }, root);
	};
	for (const { text, at, author } of answers) {
		// What it said to a worker or a routine isn't for the phone.
		if (at <= since || author?.kind !== "person") continue;
		await back(text, at);
		await store.answered({ thing, session, at }, root);
		if (at > last) {
			onIt.delete(key);
			return;
		}
		// That was for an earlier text: the wait for the last one's own starts with it.
		if (onIt.get(key)?.sent === false) onIt.set(key, { due: last + ON_IT_AFTER(), sent: false });
	}
	const [facts] = await (await root.get(Things, {})).factsOf({ rows: [session as string as WorkspaceId] }, root);
	const summary = facts?.summary as SessionSummary | null | undefined;
	const ended = summary?.run === "failed" || summary?.run === "stopped";
	const word = onIt.get(key);
	if (word !== undefined && isOnItDue(word, Date.now()) && (summary?.busy ?? 0) > 0) {
		// Tried once: late, it would say nothing.
		onIt.set(key, { ...word, sent: true });
		const id = `on-it:${session}:${word.due}`;
		await deliver({ id, session, title: "", text: ON_IT, urgency: "now", ask: "none" }, root, ["texts"]);
	}
	if (!ended || summary.busy > 0 || Date.now() - last < SETTLE) return;
	onIt.delete(key);
	await store.answered({ thing, session, at: null }, root);
	await back(`I couldn't finish that: ${summary.reason ?? "it was stopped"}. It's in Roam.`, Date.now());
}
