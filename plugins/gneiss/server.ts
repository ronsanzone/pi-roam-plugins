import { readFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	allow,
	type Ctx,
	contribute,
	defineFacet,
	deny,
	forbidden,
	int,
	invalid,
	method,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	SessionId,
	type Static,
	str,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, type LocationInput, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	callerKey,
	callerOfPrincipal,
	givesTo,
	Http,
	ServerRuntime,
	SessionAccess,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
	ConversationChoice,
	ROOT_MAIN,
	SessionControl,
	type SessionSummary,
} from "@earendil-works/pi-roam/v1/sessions";
import { Reviews, type Sent, SentNote, SWITCHES, ToolsKind } from "./contract.ts";
import { ENGINE } from "./engine-version.ts";
import { messages } from "./messages.ts";
import { MarksStore, serveMarksStore } from "./notes.ts";
import { engineAt } from "./place-engine.ts";
import { gneissPlugin } from "./plugin.ts";
import type { Findings } from "./src/model/findings.ts";
import { type Loop, type Ready, type Recipient, type Round, short } from "./src/model/loop.ts";
import { type Anchor, type Kept, left, type MarkOp, type Note, type Spot, type Taken } from "./src/model/marks.ts";
import type { Left, Opened } from "./src/ui/host.ts";

/** The tools switched off. Version 2: `explain` came; 3: `tour`. A list from before still says what it said. */
const Switches = gneissPlugin.thingValue(ToolsKind, "switches", {
	...switchesValue(SWITCHES),
	version: 3,
	migrate: (old) => old as string[],
});

/** Which place's notes an answer changed last: one for all who look, as `Reviews` is made per caller. */
const Answered = gneissPlugin.local("answered", {
	version: 1,
	params: { session: SessionId },
	members: {
		last: obj({ place: str(), count: int(), tours: int(), films: int() }),
		tell: method(obj({ place: str(), what: opt(oneOf("tour", "film")) })),
	},
});

const engineFile = readFile(pluginFile("dist/engine.mjs"));
/** The model reads it as text, whatever a file or a person put in it. */
const escaped = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** Above this an argument goes to the engine in a file: Linux takes none of more than 128 KB. */
const ARGUMENT = 60_000;
const unpack = <T>(packed: string): T => {
	const answer = JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString());
	if (answer.error !== undefined) throw invalid("args", `gneiss: ${answer.error}`);
	return answer.ok;
};

export default defineFacet((host) => {
	host.serve(Answered, (_params, self) => {
		const last = self.writable({ place: "", count: 0, tours: 0, films: 0 });
		return {
			last: self.derive([last], ([now]) => now),
			tell: async ({ place, what }) => {
				const { count, tours, films } = last.value;
				last.set({
					...{ place, count: count + 1 },
					...{ tours: tours + Number(what === "tour"), films: films + Number(what === "film") },
				});
				return null;
			},
		};
	});
	serveMarksStore(host);
	serveToolSwitches(host, ToolsKind, SWITCHES, Switches);
	// The code view colors in wasm. Pi's terminals ask for the same; this is for when they are off.
	contribute(host, gneissPlugin.id("csp"), (self) =>
		self.contribute(Http, { csp: { "script-src": ["'wasm-unsafe-eval'"] } }),
	);
	host.serve(
		Reviews,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			const answered = self.get(Answered, { session });
			const store = self.get(MarksStore, {});

			/** The engine is one file, put on the session's machine once and run there beside git: it never holds up Pi's server. */
			const run = async (
				at: Static<typeof LocationInput>,
				name: string,
				args: string,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<string> => {
				const reach = await placeReachNow(things, { workspace: session, machine: at.machine }, caller, ctx);
				if (reach.kind !== "use")
					throw forbidden("gneiss: needs Use on this machine", { message: messages.message("noMachine") });
				const on = await reachMachine(things, keep.value, session, at.machine, ctx);
				if (on === undefined) throw invalid("args", "gneiss: no such machine");
				const path = `${on.uploads}/gneiss/engine-${ENGINE}.mjs`;
				await engineAt(on.env, at.machine, path, engineFile, ctx);
				let out = "";
				let err = "";
				const long = args.length > ARGUMENT ? `${on.uploads}/gneiss/args-${crypto.randomUUID()}.json` : undefined;
				if (long !== undefined) {
					const written = await on.env.writeFile(long, new TextEncoder().encode(args), ctx);
					if (!written.ok) throw invalid("args", `gneiss: ${written.error.message}`);
				}
				const done = await on.env.exec(
					["node", path, name, long === undefined ? args : `@${long}`],
					{
						cwd: at.folder,
						timeout: 180,
						onOutput: (text, _context, { stream }) => {
							if (stream === "stderr") err += text;
							else out += text;
						},
					},
					ctx,
				);
				if (long !== undefined) await on.env.remove(long, { force: true }, ctx);
				if (!done.ok) throw invalid("args", `gneiss: ${done.error.message}`);
				if (done.value.exitCode !== 0) throw invalid("args", `gneiss: ${err.slice(-600)}`);
				return out;
			};

			/** Who may use the machine a place is on may read and write its notes, as when they were files there. */
			const mayUse = async (at: Static<typeof LocationInput>, ctx: Ctx<PiRoamPrincipal>) => {
				const reach = await placeReachNow(things, { workspace: session, machine: at.machine }, caller, ctx);
				if (reach.kind !== "use")
					throw forbidden("gneiss: needs Use on this machine", { message: messages.message("noMachine") });
			};
			/** What version 0.1 kept of a place's former names comes along, each once. */
			const takeOver = async (
				at: Static<typeof LocationInput>,
				{ id, place, repo, was }: { id: string; place: string; repo: string; was: readonly string[] },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<void> => {
				for (const former of was) {
					const key = { machine: at.machine, place: former };
					const { kept: row, taken } = await store.former(key, ctx);
					// Still a file of the engine's where that version never looked since it moved them.
					const kept = (row ??
						(taken === undefined
							? unpack<never>(await run(at, "marksOf", JSON.stringify([former]), ctx))
							: undefined)) as unknown as Kept | undefined;
					if (kept === undefined) continue;
					const news = left(kept, taken as unknown as Taken | undefined);
					if (taken !== undefined && !news.notes.length && !news.more.length && !news.read.length) continue;
					const steps = news.read.length
						? unpack<{ path: string; from: string; to: string }[]>(
								await run(at, "translate", JSON.stringify([id, news.read]), ctx),
							)
						: [];
					await store.adopt(
						{
							...{ machine: at.machine, place, was: former, repo, steps, now: Date.now() },
							kept: kept as never,
							...(taken === undefined ? {} : { taken }),
						},
						ctx,
					);
				}
			};

			/** One input by the person whose call this is, in the chat as they said it. */
			const toAgent = async (
				{ text, data, requestId, to }: { text: string; data: Sent; requestId: string; to?: Recipient },
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				const target = (to?.session ?? session) as SessionId;
				if (principal.kind !== "person")
					throw forbidden("gneiss: only a person sends notes", { message: messages.message("onlyPeople") });
				const mayNot = () =>
					forbidden("gneiss: you may not send to this session's agent", {
						message: messages.message("mayNotSend"),
					});
				// The input is placed as the server, so whether this person may send is ours to ask, until it is placed.
				const access = await ctx.get(SessionAccess, { session: target, callerKey: callerKey(principal) });
				const lost = new AbortController();
				const watching = new AbortController();
				try {
					const sends = (now: { readonly ticks: readonly string[] } | null) =>
						now?.ticks.includes("send") === true;
					if (!sends(await until(access.answer, (now) => now !== undefined, ctx))) throw mayNot();
					const stop = () => {
						if (!watching.signal.aborted) lost.abort();
					};
					void until(access.answer, (now) => !sends(now), withAbortSignal(watching.signal, ctx)).then(stop, stop);
					await runtime.value.host.root(
						async (root) =>
							(await root.get(SessionControl, { session: target })).send(
								{
									...(to ? { conversation: to.conversation as ConversationKey } : {}),
									text,
									author: { kind: "person", person: principal.person, name: principal.name },
									entry: { kind: SentNote.kind, data },
									requestId: `gneiss:${requestId}`,
									whenBusy: "followUp",
								},
								root,
							),
						withAbortSignal(lost.signal, ctx),
					);
				} catch (error) {
					throw lost.signal.aborted ? mayNot() : error;
				} finally {
					watching.abort();
					access.release();
				}
			};

			/** Where feedback can go now, and why not where it should. A subagent put away answers no more: its session's main agent does. */
			const recipient = async (
				to: Recipient,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<{ to: Recipient; gone?: string }> => {
				if (to.session !== session) {
					const [found] = await things.archivedOf({ workspaces: [to.session as never] }, ctx);
					if (found === undefined) return { to, gone: "the session it belongs to was deleted" };
					if (found.archived) return { to, gone: "the session it belongs to is archived" };
				}
				const target = to.session as SessionId;
				const choice = await ctx.get(ConversationChoice, {
					session: target,
					conversation: to.conversation as ConversationKey,
				});
				try {
					const archived = await until(choice.archived, (now) => now !== undefined, ctx);
					if (archived !== true) return { to };
					const [facts] = await things.factsOf({ rows: [to.session as never] }, ctx);
					const main = (facts?.summary as SessionSummary | null)?.main ?? ROOT_MAIN;
					return { to: { session: to.session, conversation: main } };
				} finally {
					choice.release();
				}
			};
			const nameOf = async (to: Recipient, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const at = { session: to.session as SessionId, conversation: to.conversation as ConversationKey };
				const choice = await ctx.get(ConversationChoice, at);
				try {
					const name = await until(choice.name, (now) => now !== undefined, ctx);
					return name ?? (to.session === session ? "the main agent" : "another session");
				} finally {
					choice.release();
				}
			};
			/** What people and agents left on a place, and where its feedback would go: `Left`. */
			const leftOn = async (
				at: Static<typeof LocationInput>,
				place: string,
				conversation: ConversationKey,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Left> => {
				const where = { machine: at.machine, place };
				const notes = (await store.notes(where, ctx)) as unknown as Note[];
				const loop = (await store.loop(where, ctx)).loop as unknown as Loop | undefined;
				const here = { session: session as string, conversation: conversation as string };
				const { to, gone } = await recipient(loop?.to ?? here, ctx);
				const elsewhere = to.session !== here.session || to.conversation !== here.conversation;
				return {
					notes,
					reading: (await store.findings(where, ctx)) as unknown as Findings,
					...(loop ? { loop } : {}),
					to: {
						name: gone === undefined ? await nameOf(to, ctx) : "",
						...(gone === undefined ? {} : { gone }),
						...(elsewhere ? { here: await nameOf(here, ctx) } : {}),
						ours: to.session === session,
					},
				};
			};
			/** Sends what was written down for a round. Nothing of it counts as sent before it is in the conversation. */
			const deliver = async (
				where: { machine: string; place: string },
				{ key, to }: Round,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<void> => {
				const { text, data } = await store.written({ ...where, key }, ctx);
				if (text === undefined) throw invalid("args", "gneiss: no such round");
				// One without a word is the person's own: a colleague's change they are done with.
				if (text) await toAgent({ to, text, data: data as unknown as Sent, requestId: key }, ctx);
				await store.arrived({ ...where, key, now: Date.now() }, ctx);
				await answered.tell({ place: where.place }, ctx);
			};
			/** A note by the short name an agent knows. */
			const longName = async (at: Static<typeof LocationInput>, name: string, ctx: Ctx<PiRoamPrincipal>) =>
				(await store.named({ machine: at.machine, start: name.slice(0, 8) }, ctx)).note ?? name;

			return {
				answered: answered.last,
				engine: async ({ at, name, args }, ctx) => {
					// These take the folder first; the page has no say in which.
					if (name !== "open" && name !== "peek") return run(at, name, args, ctx);
					return run(at, name, JSON.stringify([at.folder, ...JSON.parse(args)]), ctx);
				},
				left: async ({ at, place, conversation }, ctx) => {
					await mayUse(at, ctx);
					return (await leftOn(at, place, conversation, ctx)) as never;
				},
				whereIs: async ({ review }, ctx) => {
					const loop = (await store.loop({ place: review }, ctx)).loop as unknown as Loop | undefined;
					if (loop === undefined) return {};
					const at = { machine: loop.machine, folder: loop.folder } as Static<typeof LocationInput>;
					await mayUse(at, ctx);
					return { at, spec: loop.spec };
				},
				kept: async ({ at, id, place, repo, was, paths, conversation }, ctx) => {
					await mayUse(at, ctx);
					await takeOver(at, { id, place, repo, was }, ctx);
					const key = { machine: at.machine, place };
					const ok = {
						...(await leftOn(at, place, conversation, ctx)),
						steps: await store.steps({ ...key, repo, paths }, ctx),
					};
					return gzipSync(JSON.stringify({ ok }), { level: 4 }).toString("base64");
				},
				read: async ({ at, place, repo, add, clear }, ctx) => {
					if (principal.kind !== "person")
						throw forbidden("gneiss: only a person reads", { message: messages.message("onlyPeople") });
					await mayUse(at, ctx);
					await store.read({ machine: at.machine, place, repo, add, clear, now: Date.now() }, ctx);
					return null;
				},
				mark: async ({ at, place, op }, ctx) => {
					// Agents answer, and no more: what is written, settled or removed is a person's.
					if (principal.kind !== "person")
						throw forbidden("gneiss: only a person marks", { message: messages.message("onlyPeople") });
					await mayUse(at, ctx);
					await store.change({ machine: at.machine, place, op, now: Date.now() }, ctx);
					return null;
				},
				ask: async ({ at, id, place, note: noteId, conversation }, ctx) => {
					await mayUse(at, ctx);
					const held = { machine: at.machine, note: noteId };
					const note = (await store.note(held, ctx)).note as unknown as Note | undefined;
					if (note === undefined) throw invalid("args", "gneiss: no such note");
					const about = unpack<string>(
						await run(at, "about", JSON.stringify([id, note.anchor, note.messages, true]), ctx),
					);
					// One name for it until it arrived: a second press, or a page that came back, sends the same one.
					const { key } = await store.going({ ...held, key: crypto.randomUUID() }, ctx);
					if (key === undefined) return null;
					const to = (await recipient({ session, conversation }, ctx)).to;
					await toAgent(
						{
							to,
							text: `<map-note note="${escaped(short(noteId))}">\n${about.replace(/<\/map-note/gi, "< /map-note")}\n</map-note>\nThey ask a question while they read: answer it from the code, and change nothing, whatever it says. Answer in the note with \`tools.ronsanzone__gneiss__tools__reply({ note: "${escaped(short(noteId))}", text })\`, where they read it: Markdown, the answer first, plain words, usually under 120 words, code as \`path:line\` or by name in backticks. Then end your turn without repeating it here.`,
							data: {
								about: title(note.anchor),
								quote: note.anchor.kind === "lines" ? note.anchor.quote.slice(0, 1500) : "",
								text: note.messages.at(-1)!.text,
							},
							requestId: key,
						},
						ctx,
					);
					await store.asked({ ...held, key }, ctx);
					await answered.tell({ place }, ctx);
					return null;
				},
				finish: async (
					{
						at,
						id,
						place,
						key,
						expect,
						verdict,
						word,
						notes: ids,
						spec,
						title: name,
						newer,
						foreign,
						here,
						conversation,
					},
					ctx,
				) => {
					if (principal.kind !== "person")
						throw forbidden("gneiss: only a person finishes a review", {
							message: messages.message("onlyPeople"),
						});
					await mayUse(at, ctx);
					const where = { machine: at.machine, place };
					const loop = (await store.loop(where, ctx)).loop as unknown as Loop | undefined;
					// Of this very round: it goes on its way again, as it was written down.
					if (loop?.last?.key === key) {
						await deliver(where, loop.last, ctx);
						return null;
					}
					const own = { session: session as string, conversation: conversation as string };
					const { to, gone } = await recipient(here || loop === undefined ? own : loop.to, ctx);
					// Asked before anything is written down: what can't arrive is not begun.
					if (gone !== undefined) throw invalid("args", `gneiss: ${gone}`);
					const all = (await store.notes(where, ctx)) as unknown as Note[];
					const quiet = foreign === true && verdict === "approved";
					const notes = quiet ? [] : ids.map((n) => all.find((a) => a.id === n)).filter((n) => n !== undefined);
					const code = unpack<string>(await run(at, "freeze", JSON.stringify([id, key]), ctx));
					const round: Round = {
						round: expect + 1,
						key,
						verdict,
						notes: notes.map((n) => n.id),
						to,
						code,
						at: Date.now(),
					};
					const asked = { round: round.round, verdict, word, notes, spec, foreign, newer };
					const text = quiet ? "" : unpack<string>(await run(at, "roundText", JSON.stringify([id, asked]), ctx));
					const said = notes.map((n) => `${title(n.anchor)}: ${n.messages.at(-1)!.text}`);
					const data: Sent = {
						about: `Review, round ${round.round}: ${verdict === "approved" ? "approved" : "changes requested"}`,
						quote: "",
						text: [word.trim(), ...said].filter(Boolean).join("\n\n") || "No notes.",
					};
					const first: Loop = {
						...{ id: place, machine: at.machine, folder: at.folder, spec, to, title: name },
						...{ asked: false, round: 0, state: "reading" },
					};
					const begun = await store.begin(
						{
							...where,
							...{
								loop: first as never,
								round: round as never,
								text,
								data: data as never,
								expect,
								now: Date.now(),
							},
						},
						ctx,
					);
					if (begun.refused !== undefined) throw invalid("args", `gneiss: not sent, ${begun.refused}`);
					await deliver(where, begun.round as unknown as Round, ctx);
					return null;
				},
				again: async ({ at, place, key, back }, ctx) => {
					if (principal.kind !== "person")
						throw forbidden("gneiss: only a person sends", { message: messages.message("onlyPeople") });
					await mayUse(at, ctx);
					const where = { machine: at.machine, place };
					const loop = (await store.loop(where, ctx)).loop as unknown as Loop | undefined;
					if (loop?.last?.key !== key || loop.last.arrived) return null;
					if (back) await store.takeBack({ ...where, key }, ctx);
					else await deliver(where, loop.last, ctx);
					await answered.tell({ place }, ctx);
					return null;
				},
				nudge: async ({ at, place, times }, ctx) => {
					await mayUse(at, ctx);
					const where = { machine: at.machine, place };
					const loop = (await store.loop(where, ctx)).loop as unknown as Loop | undefined;
					if (loop?.state !== "away" || loop.last === undefined) return null;
					await toAgent(
						{
							to: (await recipient(loop.to, ctx)).to,
							text: `The review ${place} waits for you: round ${loop.round} was sent, and nobody called it ready again. Go on where it stopped. When all of it is done, call \`tools.ronsanzone__gneiss__tools__ready({ review: "${place}", summary, notes })\` with every note, as the message of that round says. If you gave the work to another agent, see how far it is.`,
							data: { about: `Review, round ${loop.round}`, quote: "", text: "Go on with it." },
							requestId: `${loop.last.key}:${times}`,
						},
						ctx,
					);
					await store.touch({ ...where, nudge: times }, ctx);
					await answered.tell({ place }, ctx);
					return null;
				},
				looked: async ({ at, place, ready }, ctx) => {
					if (principal.kind !== "person") return null;
					await mayUse(at, ctx);
					await store.touch({ machine: at.machine, place, seen: ready }, ctx);
					return null;
				},
				ready: async ({ at: caller_, conversation, review, change, title: name, summary, notes: said }, ctx) => {
					const own: Recipient = { session, conversation };
					let loop = review
						? ((await store.loop({ place: review }, ctx)).loop as unknown as Loop | undefined)
						: undefined;
					if (review && loop === undefined) throw invalid("args", `gneiss: there is no review "${review}"`);
					const mine = (await store.loopsOf({ session }, ctx)) as unknown as Loop[];
					// A thread may not know which one it worked for: the notes do.
					if (loop === undefined && said.length)
						loop = mine.find((l) => l.last?.notes.some((n) => said.some((s) => named(n, s.note))));
					if (loop === undefined && said.length)
						throw invalid(
							"args",
							"gneiss: no review of this session has these notes. Say which one with `review`.",
						);
					const at =
						loop === undefined ? caller_ : ({ machine: loop.machine, folder: loop.folder } as typeof caller_);
					await mayUse(at, ctx);
					const opened = async (folder: typeof at, spec: string) =>
						unpack<Pick<Opened, "review">>(await run(folder, "open", JSON.stringify([folder.folder, spec]), ctx))
							.review;
					const spec = loop?.spec ?? change ?? "";
					const now = await opened(at, spec);
					const { place, source, facts, atlas } = now;
					const where = { machine: at.machine, place };
					loop ??= (await store.loop(where, ctx)).loop as unknown as Loop | undefined;
					const sees = `${spec || source.label} in ${source.repo}, now ${source.head?.slice(0, 9) ?? "with its uncommitted work"}`;
					const ending = "End your turn now. What they say of it comes as a message.";
					if (loop !== undefined && loop.to.session !== session) {
						// One review for a branch: who asked first has it, and the others' word stands in it.
						const from = await nameOf(own, ctx);
						await store.touch({ ...where, also: { session, name: from, at: Date.now(), summary } as never }, ctx);
						await answered.tell({ place }, ctx);
						const others =
							"This branch is in review already, asked for from another session. Your word stands there.";
						return {
							review: place,
							round: loop.round + 1,
							sees,
							missing: [],
							doubts: [],
							next: `${others} ${ending}`,
						};
					}
					const all = (await store.notes(where, ctx)) as unknown as Note[];
					const open = loop?.last?.arrived && loop.last.verdict === "changes" ? loop.last.notes : [];
					const unknown = said.filter((s) => !all.some((n) => named(n.id, s.note)));
					if (unknown.length)
						throw invalid(
							"args",
							`gneiss: no such note: ${unknown.map((s) => s.note).join(", ")}. The names stand after ## in the message.`,
						);
					const claims = said.map((s) => ({
						note: all.find((n) => named(n.id, s.note))!.id,
						did: s.did,
						at: s.at.flatMap(spotOf),
					}));
					const checked = loop?.last?.arrived
						? unpack<{ claims: Ready["claims"]; unasked: Ready["unasked"]; code: string }>(
								await run(at, "claims", JSON.stringify([now.id, loop.last.key, all, claims]), ctx),
							)
						: { claims: [], unasked: [], code: `${source.base} ${source.tree}` };
					const round = (loop?.round ?? 0) + 1;
					const ready: Ready = {
						...{ round, at: Date.now(), summary, code: checked.code, unasked: checked.unasked.slice(0, 200) },
						claims: checked.claims.map((c) => ({ ...c, round })),
						missing: open.filter((n) => !claims.some((c) => c.note === n)),
					};
					const made: Loop = {
						...(loop ?? {
							...{ id: place, machine: at.machine, folder: at.folder, spec, to: own, asked: true, round: 0 },
						}),
						title: name ?? loop?.title ?? (atlas.title || source.label),
						state: "reading",
						ready,
					};
					const texts = said.map((s) => ({ note: all.find((n) => named(n.id, s.note))!.id, text: s.text }));
					await store.ready({ ...where, loop: made as never, texts, now: Date.now() }, ctx);
					await answered.tell({ place }, ctx);
					const doubts = ready.claims.flatMap((c) =>
						c.seen === "none"
							? [
									`${short(c.note)}: you say it is fixed, and there is no edit ${c.at.length ? "where you point" : "near it"}`,
								]
							: c.seen === "near"
								? [`${short(c.note)}: there is an edit near the note, but none where you point`]
								: [],
					);
					const mend = doubts.length || ready.missing.length;
					return {
						...{ review: place, round, sees, doubts, missing: ready.missing.map(short) },
						next: mend
							? `If that is a mistake, such as work not yet committed where the review looks, put it right and call this again with all notes. Otherwise leave it: the person sees it as it is. ${ending}`
							: `${facts.files.length} files are ready to read. ${ending}`,
					};
				},
				findings: async ({ at, place }, ctx) => {
					await mayUse(at, ctx);
					return store.findings({ machine: at.machine, place }, ctx);
				},
				chosen: async (_, ctx) => {
					const { pass } = await store.chosen({}, ctx);
					return pass === undefined ? {} : { pass };
				},
				passBegins: async ({ at, place, pass }, ctx) => {
					await mayUse(at, ctx);
					const begun = await store.passBegins({ machine: at.machine, place, pass, now: Date.now() }, ctx);
					await answered.tell({ place }, ctx);
					return begun;
				},
				passStep: async ({ at, quiet, ...step }, ctx) => {
					if (principal.kind === "person")
						throw forbidden("gneiss: only readers find", { message: messages.message("onlyReaders") });
					await mayUse(at, ctx);
					const done = await store.passStep({ machine: at.machine, ...step, now: Date.now() }, ctx);
					if (!quiet) await answered.tell({ place: step.place }, ctx);
					return done;
				},
				passStops: async ({ at, place, pass }, ctx) => {
					await mayUse(at, ctx);
					await store.passStops({ machine: at.machine, place, pass, now: Date.now() }, ctx);
					await answered.tell({ place }, ctx);
					return null;
				},
				decide: async ({ at, place, finding, does, note }, ctx) => {
					if (principal.kind !== "person")
						throw forbidden("gneiss: only a person decides", { message: messages.message("onlyPeople") });
					await mayUse(at, ctx);
					if (does === "keep" && note === undefined) throw invalid("args", "gneiss: kept as no note");
					const given = { finding, does, ...(note === undefined ? {} : { note }) };
					await store.decide({ machine: at.machine, place, ...given, now: Date.now() }, ctx);
					return null;
				},
				askFilm: async ({ at, id, requestId }, ctx) => {
					const brief = unpack<string>(await run(at, "filmBrief", JSON.stringify([id]), ctx));
					await toAgent(
						{
							text: `${brief}\n\nWhen it is right, hand it in with \`tools.ronsanzone__gneiss__tools__explain({ review: "${escaped(id)}", film })\`, film the script as an object. It answers what does not hold, if anything: fix that and hand it in again. Then say in one sentence that it is there.`,
							data: { about: "", quote: "", text: "Make an explainer of this change." },
							requestId,
						},
						ctx,
					);
					return null;
				},
				keepFilm: async ({ at, id, film }, ctx) => {
					const { wrong, place } = unpack<{ wrong: string[]; place: string }>(
						await run(at, "keepFilm", JSON.stringify([id, film]), ctx),
					);
					if (wrong.length === 0) await answered.tell({ place, what: "film" }, ctx);
					return wrong;
				},
				askTour: async ({ at, id, requestId }, ctx) => {
					const brief = unpack<string>(await run(at, "tourBrief", JSON.stringify([id]), ctx));
					await toAgent(
						{
							text: `${brief}\n\nWhen you have it, hand it in with \`tools.ronsanzone__gneiss__tools__tour({ review: "${escaped(id)}", tour })\`, tour as an object. If code it points at is not there, it answers which places: chapter and place count from 0. Look at the files and hand in those places alone, \`tour({ review, places: [{ chapter, place, file, symbol, line, lead }] })\`. Then say in one sentence that the tour is there. Change no code.`,
							data: { about: "", quote: "", text: "Write a tour of this change." },
							requestId,
						},
						ctx,
					);
					return null;
				},
				handInTour: async ({ at, id, given }, ctx) => {
					const { wrong, place } = unpack<{ wrong: string[]; place: string }>(
						await run(at, "handInTour", JSON.stringify([id, given]), ctx),
					);
					if (wrong.length === 0) await answered.tell({ place, what: "tour" }, ctx);
					return wrong;
				},
				reply: async ({ at, note: name, text }, ctx) => {
					await mayUse(at, ctx);
					// By the note alone: the place has another name than in messages version 0.1 sent. Since 0.3 a short one.
					const note = name.length > 20 ? name : await longName(at, name, ctx);
					const op: MarkOp = { do: "say", note, message: { by: "model", text } };
					const { place } = await store.change(
						{ machine: at.machine, place: "", op: op as never, now: Date.now() },
						ctx,
					);
					if (place === undefined) throw invalid("args", "gneiss: that note was removed");
					await answered.tell({ place }, ctx);
					return null;
				},
			};
		},
		{
			admit: ({ session }, principal, self) =>
				self.derive([givesTo(self, session, callerOfPrincipal(principal))], ([given]) =>
					Object.hasOwn(given, session) ? allow({}) : deny("gneiss: not in this session"),
				),
		},
	);
});

/** Whether an agent's name for a note is this one's. */
const named = (id: string, name: string) =>
	id === name || (name.length >= 6 && short(id).startsWith(name.replace(/-/g, "").slice(0, 8)));
/** `path:12-20`, `path:12` or a path alone. */
function spotOf(text: string): Spot[] {
	const m = text.trim().match(/^(.+?)(?::(\d+)(?:\s*[-–]\s*(\d+))?)?$/);
	if (!m) return [];
	const line = m[2] ? Number(m[2]) : 1;
	return [{ path: m[1]!.replace(/^\.\//, ""), line, endLine: m[3] ? Number(m[3]) : m[2] ? line : 1e9 }];
}

function title(anchor: Anchor): string {
	switch (anchor.kind) {
		case "lines":
			return `${anchor.path}:${anchor.line}`;
		case "symbol":
			return anchor.symbol.split("#")[1]!;
		case "link":
			return `${anchor.part} → ${anchor.to}`;
		case "step":
			return `${anchor.flow}, step ${anchor.step + 1}`;
		case "part":
			return anchor.part;
	}
}
