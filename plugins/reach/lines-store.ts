// The ways to the owner a person set up, each a row: its settings, what it waits for, and what it owes an answer to.
// Server code of this plugin only: it checks no caller.
import {
	arr,
	bool,
	eq,
	type FacetHost,
	int,
	json,
	method,
	nullable,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Channel, ChannelId } from "./contract.ts";
import { reachPlugin } from "./plugin.ts";

/** A question that can be answered elsewhere; `id` as the provider names it. */
export const Pending = obj({ id: str(), session: SessionId, question: str() });
export type Pending = Static<typeof Pending>;

/** A session the owner wrote to from outside: its answers after `since` go back; `last`: when they last wrote. */
const Owed = obj({ session: SessionId, since: int(), last: int() });

export const Line = obj({
	thing: ChannelId,
	workspace: WorkspaceId,
	channel: Channel,
	/** Who set it up: what comes in is their word. */
	person: nullable(obj({ person: PersonId, name: str() })),
	/** Its secret's name in the vault; empty: none. */
	token: str(),
	/** When it was set up: nothing older is read. */
	since: int(),
	cursor: nullable(int()),
	/** Its last look for what came in failed. */
	deaf: bool(),
	pending: arr(Pending),
	owed: arr(Owed),
});
export type Line = Static<typeof Line>;

const Of = obj({ thing: ChannelId });
/** The questions one keeps; the oldest goes when another comes. */
const PENDING_MAX = 20;

export const Lines = reachPlugin.local("lines", {
	version: 1,
	params: {},
	members: {
		rows: queries(Line, { one: Of }),
		all: method(obj({}), arr(Line)),
		put: method(Line),
		clear: method(Of),
		/** After a send: what is wrong with it, if anything, and the question it asked. */
		sent: method(obj({ thing: ChannelId, problem: str(), pending: opt(Pending), now: int() })),
		/** What came in reached its sessions. */
		took: method(
			obj({
				thing: ChannelId,
				sessions: arr(SessionId),
				settled: arr(str()),
				cursor: nullable(int()),
				/** From before the first of it was sent on. */
				since: int(),
				/** From before the last of it was. */
				last: int(),
				now: int(),
			}),
		),
		failed: method(obj({ thing: ChannelId, problem: str() })),
		/** The answer a session gave at `at` went back; `null`: nothing more is owed to it. */
		answered: method(obj({ thing: ChannelId, session: SessionId, at: nullable(int()) })),
	},
});

const Rows = reachPlugin.table("lines", {
	version: 1,
	columns: { thing: ChannelId, line: json(Line, { version: 1 }) },
	key: ["thing"],
});

export function serveLines(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Lines, (_params, self) => {
		const rows = self.table(Rows);
		type Ctx = Parameters<typeof self.tx>[1];
		const change = (thing: ChannelId, fn: (line: Line) => Line, ctx: Ctx) =>
			self.tx(async (tx) => {
				const row = await tx.get(rows, { thing });
				if (row === undefined) return null;
				const line = fn(row.line);
				if (line !== row.line) tx.update(rows, { thing }, { line });
				return null;
			}, ctx);
		return {
			rows: self.queries(
				rows,
				{ map: ({ line }) => line, reads: ["line"] },
				{ one: ({ thing }: { thing: ChannelId }) => query(Rows).where((row) => eq(row.thing, thing)) },
			),
			all: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = [];
					for await (const { line } of tx.rows(rows, query(Rows))) found.push(line);
					return found;
				}, ctx),
			put: (line, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { thing: line.thing })) === undefined) tx.put(rows, { thing: line.thing, line });
					else tx.update(rows, { thing: line.thing }, { line });
					return null;
				}, ctx),
			clear: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { thing });
					return null;
				}, ctx),
			sent: ({ thing, problem, pending, now }, ctx) =>
				change(
					thing,
					(line) => ({
						...line,
						channel: { ...line.channel, problem, ...(problem === "" ? { sent: now } : {}) },
						pending:
							pending === undefined
								? line.pending
								: [...line.pending.filter(({ id }) => id !== pending.id), pending].slice(-PENDING_MAX),
					}),
					ctx,
				),
			took: ({ thing, sessions, settled, cursor, since, last, now }, ctx) =>
				change(
					thing,
					(line) => {
						if (sessions.length === 0 && settled.length === 0 && cursor === line.cursor && !line.deaf)
							return line;
						const kept = line.owed.filter(({ session }) => !sessions.includes(session));
						return {
							...line,
							cursor,
							deaf: false,
							channel: {
								...line.channel,
								...(line.deaf ? { problem: "" } : {}),
								...(sessions.length === 0 ? {} : { heard: now }),
							},
							pending: line.pending.filter(({ id }) => !settled.includes(id)),
							owed: [
								...kept,
								...sessions.map((session) => ({
									session,
									since: line.owed.find((each) => each.session === session)?.since ?? since,
									last,
								})),
							],
						};
					},
					ctx,
				),
			failed: ({ thing, problem }, ctx) =>
				change(
					thing,
					(line) =>
						line.deaf && line.channel.problem === problem
							? line
							: { ...line, deaf: true, channel: { ...line.channel, problem } },
					ctx,
				),
			answered: ({ thing, session, at }, ctx) =>
				change(
					thing,
					(line) => ({
						...line,
						owed: line.owed.flatMap((each) =>
							each.session !== session
								? [each]
								: // One that came after this answer still waits for its own.
									at === null || at > each.last
									? []
									: [{ ...each, since: at }],
						),
					}),
					ctx,
				),
		};
	});
}
