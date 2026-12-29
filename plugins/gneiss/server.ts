import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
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
	type PiRoamPrincipal,
	SessionId,
	type Static,
	str,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type LocationInput, switchesValue } from "@earendil-works/pi-roam/v1/harness";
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
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { Reviews, type Sent, SentNote, SWITCHES, ToolsKind } from "./contract.ts";
import { ENGINE } from "./engine-version.ts";
import { messages } from "./messages.ts";
import { MarksStore, serveMarksStore } from "./notes.ts";
import { engineAt } from "./place-engine.ts";
import { gneissPlugin } from "./plugin.ts";
import type { Anchor, MarkOp, Marks } from "./src/model/marks.ts";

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
	members: { last: obj({ place: str(), count: int() }), tell: method(str()) },
});

const engineFile = readFile(pluginFile("dist/engine.mjs"));
/** The model reads it as text, whatever a file or a person put in it. */
const escaped = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const unpack = <T>(packed: string): T => {
	const answer = JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString());
	if (answer.error !== undefined) throw invalid("args", `gneiss: ${answer.error}`);
	return answer.ok;
};

export default defineFacet((host) => {
	host.serve(Answered, (_params, self) => {
		const last = self.writable({ place: "", count: 0 });
		return {
			last: self.derive([last], ([now]) => now),
			tell: async (place) => {
				last.set({ place, count: last.value.count + 1 });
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
				const done = await on.env.exec(
					["node", path, name, args],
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
			const marksOf = async (
				at: Static<typeof LocationInput>,
				place: string,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Marks> => {
				await mayUse(at, ctx);
				const key = { machine: at.machine, place };
				const here = (await store.of(key, ctx)).marks;
				if (here !== undefined) return here as Marks;
				// First look at this place since notes moved into Pi: what the engine kept of it comes along.
				await store.adopt(
					{ ...key, marks: unpack<never>(await run(at, "marksOf", JSON.stringify([place]), ctx)) },
					ctx,
				);
				return (await store.of(key, ctx)).marks as Marks;
			};
			const mark = async (
				at: Static<typeof LocationInput>,
				place: string,
				op: MarkOp,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Marks> => {
				await marksOf(at, place, ctx);
				return (await store.change({ machine: at.machine, place, op: op as never }, ctx)) as unknown as Marks;
			};

			/** One input by the person whose call this is, in the chat as they said it. */
			const toAgent = async (
				{ text, data, requestId }: { text: string; data: Sent; requestId: string },
				ctx: Ctx<PiRoamPrincipal>,
			) => {
				if (principal.kind !== "person")
					throw forbidden("gneiss: only a person sends notes", { message: messages.message("onlyPeople") });
				const mayNot = () =>
					forbidden("gneiss: you may not send to this session's agent", {
						message: messages.message("mayNotSend"),
					});
				// The input is placed as the server, so whether this person may send is ours to ask, until it is placed.
				const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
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
							(await root.get(SessionControl, { session })).send(
								{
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

			return {
				answered: answered.last,
				engine: async ({ at, name, args }, ctx) => {
					// `open` takes the folder first; the page has no say in which.
					if (name !== "open") return run(at, name, args, ctx);
					return run(at, name, JSON.stringify([at.folder, ...JSON.parse(args)]), ctx);
				},
				marks: async ({ at, place }, ctx) => (await marksOf(at, place, ctx)) as never,
				mark: async ({ at, place, op }, ctx) => {
					await mark(at, place, op as unknown as MarkOp, ctx);
					return null;
				},
				send: async ({ at, id, place, note: noteId, requestId }, ctx) => {
					if (principal.kind !== "person")
						throw forbidden("gneiss: only a person sends notes", { message: messages.message("onlyPeople") });
					const marks = await marksOf(at, place, ctx);
					const note = marks.notes.find((n) => n.id === noteId);
					if (note === undefined) throw invalid("args", "gneiss: no such note");
					const about = unpack<string>(
						await run(at, "about", JSON.stringify([id, note.anchor, note.messages, true]), ctx),
					);
					const last = note.messages.at(-1)!;
					const ask =
						last.asked === "edit"
							? "They ask you to change the code: do it, keep to what was asked, then say in your answer what you changed."
							: "They ask a question: answer it from the code, and change nothing.";
					await toAgent(
						{
							text: `<map-note place="${escaped(place)}" note="${escaped(noteId)}">\n${about.replace(/<\/map-note/gi, "< /map-note")}\n</map-note>\n${ask} Answer in the note with \`tools.ronsanzone__gneiss__tools__reply({ place, note, text })\`, where they read it: Markdown, the answer first, plain words, usually under 120 words, code as \`path:line\` or by name in backticks. Then end your turn without repeating it here.`,
							data: {
								about: title(note.anchor),
								quote: note.anchor.kind === "lines" ? note.anchor.quote.slice(0, 1500) : "",
								text: last.text,
							},
							requestId,
						},
						ctx,
					);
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
					if (wrong.length === 0) await answered.tell(place, ctx);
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
					if (wrong.length === 0) await answered.tell(place, ctx);
					return wrong;
				},
				reply: async ({ at, place, note, text }, ctx) => {
					const marks = await mark(at, place, { do: "say", note, message: { by: "model", text } }, ctx);
					if (!marks.notes.some((n) => n.id === note)) throw invalid("args", "gneiss: that note was removed");
					await answered.tell(place, ctx);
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
