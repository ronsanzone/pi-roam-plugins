// Notes and what was read, in Pi's own database: a row per note, and one per step of a file somebody read. Version 0.1
// kept both of a place in one piece (`marks`). That table is read and never written, so the earlier version finds all
// it had; what it adds when it runs again is taken over the next time.
import {
	and,
	arr,
	bool,
	eq,
	type FacetHost,
	inArray,
	int,
	type JsonValue,
	json,
	method,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	prefix,
	query,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { gneissPlugin } from "./plugin.ts";
import { type Check, type Claimed, LIVE, type Pass, QUIET, type Reader } from "./src/model/findings.ts";
import type { Loop, Round } from "./src/model/loop.ts";
import { applyMark, type Kept, left, type MarkOp, type Note, stateOf, type Taken, takenOf } from "./src/model/marks.ts";
import { CLEARED } from "./src/model/seen.ts";

const At = { machine: str(), place: str() };
const Way = { path: str(), from: str(), to: str() };

/** Checks no caller: `Reviews` does. */
export const MarksStore = gneissPlugin.local("marks", {
	version: 3,
	params: {},
	members: {
		/** What 0.1 has of a place, and what of it was taken over: `Kept`, `Taken`. */
		former: method(obj(At), obj({ kept: opt(unknown()), taken: opt(unknown()) })),
		/**
		 * Takes over `kept`, of the place `was`, once: `taken` is what was known as taken over when it was read, and with
		 * another by now nothing is done. `steps` is what its new read marks say.
		 */
		adopt: method(
			obj({
				...At,
				was: str(),
				repo: str(),
				kept: unknown(),
				taken: opt(unknown()),
				steps: arr(obj(Way)),
				now: int(),
			}),
		),
		/** `Note`s, in the order they were begun. */
		notes: method(obj(At), arr(unknown())),
		note: method(obj({ machine: str(), note: str() }), obj({ note: opt(unknown()), place: opt(str()) })),
		/** One change of a note, `MarkOp`; answers where it belongs, nothing when it is not there. */
		change: method(obj({ ...At, op: unknown(), now: int() }), obj({ place: opt(str()) })),
		/** The `Loop` of a place, or of the review an agent names, on whatever machine it is. */
		loop: method(obj({ place: str(), machine: opt(str()) }), obj({ loop: opt(unknown()) })),
		/** The reviews whose feedback goes to this session, the newest first. */
		loopsOf: method(obj({ session: str() }), arr(unknown())),
		/**
		 * Begins a round under `key`: writes down what is sent before it is. With that key again it answers what was
		 * written the first time. `refused`: another was finished or is under way, and the page knew nothing of it.
		 */
		begin: method(
			obj({ ...At, loop: unknown(), round: unknown(), text: str(), data: unknown(), expect: int(), now: int() }),
			obj({ refused: opt(str()), text: opt(str()), data: opt(unknown()), round: opt(unknown()) }),
		),
		/** What was written down for a round, as it goes out. */
		written: method(obj({ ...At, key: str() }), obj({ text: opt(str()), data: opt(unknown()) })),
		/** The one note whose name starts so, as agents shorten it. */
		named: method(obj({ machine: str(), start: str() }), obj({ note: opt(str()) })),
		/** It is in the conversation: now its notes are sent. */
		arrived: method(obj({ ...At, key: str(), now: int() })),
		/** Takes back a round that did not arrive: its notes were never anything but written. */
		takeBack: method(obj({ ...At, key: str() })),
		/** What a question goes out under: the same each time until it arrived. */
		going: method(obj({ machine: str(), note: str(), key: str() }), obj({ key: opt(str()) })),
		asked: method(obj({ machine: str(), note: str(), key: str() })),
		/** An agent's word: opens a round, or puts another in place of what it said of the same one. */
		ready: method(obj({ ...At, loop: unknown(), texts: arr(obj({ note: str(), text: str() })), now: int() })),
		/** Small changes of a `Loop`: that it was seen, that its agent was asked to go on, that another is ready too. */
		touch: method(
			obj({ ...At, seen: opt(int()), nudge: opt(int()), also: opt(unknown()) }),
			obj({ done: opt(int()) }),
		),
		/** `Step`s of these files in any review, and all of this one's. */
		steps: method(obj({ ...At, repo: str(), paths: arr(str()) }), arr(obj({ ...Way, place: str(), at: int() }))),
		/** `clear`: files that are unread again in this review, and in no other. */
		read: method(obj({ ...At, repo: str(), add: arr(obj(Way)), clear: arr(str()), now: int() })),
		/** What readers found on a place, and who read it: `Findings` of src/model/findings.ts. */
		findings: method(obj(At), unknown()),
		/** What was read last, and where: for the models that were chosen then. */
		chosen: method(obj({}), obj({ pass: opt(unknown()), machine: opt(str()), place: opt(str()) })),
		/** Begins a `Pass`; `refused` while another reads this place. The same one again is no second one. */
		passBegins: method(obj({ ...At, pass: unknown(), now: int() }), obj({ refused: opt(str()) })),
		/**
		 * What one reader came to: its state, what it found, its verdicts. By the finding's own name, so that a step done
		 * again after a restart writes nothing twice. `stop`: it is to end.
		 */
		passStep: method(
			obj({
				...At,
				pass: str(),
				to: opt(unknown()),
				reader: opt(unknown()),
				found: arr(unknown()),
				verdicts: arr(obj({ finding: str(), check: opt(unknown()), again: opt(unknown()) })),
				unseen: arr(str()),
				unsearched: opt(arr(str())),
				now: int(),
			}),
			obj({ stop: bool() }),
		),
		/** Ends one that nobody is at any more, or asks those at it to stop. */
		passStops: method(obj({ ...At, pass: str(), now: int() })),
		/** A person's word on a finding. What is kept becomes a note in the same moment. */
		decide: method(
			obj({
				...At,
				finding: str(),
				does: oneOf("keep", "drop", "done", "undo"),
				note: opt(unknown()),
				now: int(),
			}),
		),
	},
});

const Former = gneissPlugin.table("marks", {
	version: 1,
	columns: { ...At, marks: json(unknown(), { version: 1 }) },
	key: ["machine", "place"],
});
/** By the former place's name: `Taken`. */
const Adopted = gneissPlugin.table("adopted", {
	version: 1,
	columns: { machine: str(), was: str(), taken: json(unknown(), { version: 1 }) },
	key: ["machine", "was"],
});
const Notes = gneissPlugin.table("notes", {
	version: 1,
	columns: { machine: str(), note: str(), place: str(), at: int(), body: json(unknown(), { version: 1 }) },
	key: ["machine", "note"],
	indexes: { by_place: ["place", "machine", "note"] },
});
const Steps = gneissPlugin.table("steps", {
	version: 1,
	columns: { machine: str(), repo: str(), path: str(), from: str(), to: str(), place: str(), at: int() },
	key: ["machine", "repo", "path", "from", "to", "place"],
	indexes: { by_place: ["place", "machine", "repo", "path", "from", "to"] },
});

/** By place: `Loop`. */
const Loops = gneissPlugin.table("loops", {
	version: 1,
	columns: { machine: str(), place: str(), session: str(), at: int(), body: json(unknown(), { version: 1 }) },
	key: ["machine", "place"],
	indexes: { by_place: ["place", "machine"], by_session: ["session", "machine", "place"] },
});
/** Each round that was finished, with the message as it was sent: `Round`. */
const Rounds = gneissPlugin.table("rounds", {
	version: 1,
	columns: {
		...At,
		key: str(),
		text: str(),
		data: json(unknown(), { version: 1 }),
		body: json(unknown(), { version: 1 }),
	},
	key: ["machine", "place", "key"],
});

/** Each press of the button, and what came of it: `Pass` and `Finding`. */
const Passes = gneissPlugin.table("passes", {
	version: 1,
	columns: { ...At, pass: str(), at: int(), body: json(unknown(), { version: 1 }) },
	key: ["machine", "place", "pass"],
	indexes: { by_time: ["at", "machine", "place", "pass"] },
});
const Found = gneissPlugin.table("findings", {
	version: 1,
	columns: { ...At, finding: str(), at: int(), body: json(unknown(), { version: 1 }) },
	key: ["machine", "place", "finding"],
});

/**
 * What a change does to whom: `Effect` and `Same`. Apart from the findings, and so is a pass that looked for nothing else:
 * 0.4 knows neither, and would take them for faults looked for and not found.
 */
const Reaches = gneissPlugin.table("reaches", {
	version: 1,
	columns: { ...At, finding: str(), at: int(), body: json(unknown(), { version: 1 }) },
	key: ["machine", "place", "finding"],
});
const Wide = gneissPlugin.table("wide-passes", {
	version: 1,
	columns: { ...At, pass: str(), at: int(), body: json(unknown(), { version: 1 }) },
	key: ["machine", "place", "pass"],
	indexes: { by_time: ["at", "machine", "place", "pass"] },
});

export function serveMarksStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MarksStore, (_params, self) => {
		const former = self.table(Former);
		const adopted = self.table(Adopted);
		const notes = self.table(Notes);
		const steps = self.table(Steps);
		const loops = self.table(Loops);
		const rounds = self.table(Rounds);
		const passes = self.table(Passes);
		const found = self.table(Found);
		const wide = self.table(Wide);
		const reaches = self.table(Reaches);
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		/** A pass and a claim, each in the one of two tables it is in. */
		const passAt = async (tx: Tx, key: { machine: string; place: string; pass: string }) => {
			const row = await tx.get(passes, key);
			if (row !== undefined) return { row, put: (body: JsonValue) => tx.put(passes, { ...row, body }) };
			const other = await tx.get(wide, key);
			return other && { row: other, put: (body: JsonValue) => tx.put(wide, { ...other, body }) };
		};
		const claimAt = async (tx: Tx, key: { machine: string; place: string; finding: string }) => {
			const row = await tx.get(found, key);
			if (row !== undefined) return { row, put: (body: JsonValue) => tx.put(found, { ...row, body }) };
			const other = await tx.get(reaches, key);
			return other && { row: other, put: (body: JsonValue) => tx.put(reaches, { ...other, body }) };
		};
		const json = (value: unknown) => value as JsonValue;
		return {
			findings: ({ machine, place }, ctx) =>
				self.tx(async (tx) => {
					type Row = { at: number; body: JsonValue };
					const inOrder = (rows: Row[]) => rows.sort((a, b) => a.at - b.at).map((row) => row.body);
					const all: Row[] = [];
					for await (const row of tx.rows(
						passes,
						query(Passes).where((p) => and(eq(p.machine, machine), eq(p.place, place))),
					))
						all.push({ at: row.at, body: json(row.body) });
					for await (const row of tx.rows(
						wide,
						query(Wide).where((p) => and(eq(p.machine, machine), eq(p.place, place))),
					))
						all.push({ at: row.at, body: json(row.body) });
					const faults: Row[] = [];
					for await (const row of tx.rows(
						found,
						query(Found).where((f) => and(eq(f.machine, machine), eq(f.place, place))),
					))
						faults.push({ at: row.at, body: json(row.body) });
					const effects: Row[] = [];
					for await (const row of tx.rows(
						reaches,
						query(Reaches).where((f) => and(eq(f.machine, machine), eq(f.place, place))),
					))
						effects.push({ at: row.at, body: json(row.body) });
					return json({ passes: inOrder(all), findings: inOrder(faults), reached: inOrder(effects) });
				}, ctx),
			chosen: (_, ctx) =>
				self.tx(async (tx) => {
					let last: { pass: JsonValue; machine: string; place: string; at: number } | undefined;
					for await (const row of tx.rows(
						passes,
						query(Passes).orderBy((p) => p.at, "desc"),
					)) {
						last = { pass: json(row.body), machine: row.machine, place: row.place, at: row.at };
						break;
					}
					for await (const row of tx.rows(
						wide,
						query(Wide).orderBy((p) => p.at, "desc"),
					)) {
						if (!last || row.at > last.at)
							last = { pass: json(row.body), machine: row.machine, place: row.place, at: row.at };
						break;
					}
					if (!last) return {};
					const { at: _, ...newest } = last;
					return newest;
				}, ctx),
			passBegins: ({ machine, place, pass: given, now }, ctx) =>
				self.tx(async (tx) => {
					const pass = given as unknown as Pass;
					const key = { machine, place, pass: pass.id };
					if (await passAt(tx, key)) return {};
					const others: string[] = [];
					for await (const row of tx.rows(
						passes,
						query(Passes).where((p) => and(eq(p.machine, machine), eq(p.place, place))),
					))
						others.push(row.pass);
					for await (const row of tx.rows(
						wide,
						query(Wide).where((p) => and(eq(p.machine, machine), eq(p.place, place))),
					))
						others.push(row.pass);
					for (const id of others) {
						const held = (await passAt(tx, { machine, place, pass: id }))!;
						const other = held.row.body as unknown as Pass;
						if (!LIVE(other)) continue;
						if (now - other.touched < QUIET) return { refused: "this change is being read already" };
						// One that went quiet is over.
						held.put(json({ ...over(other, now), why: "It broke off." }));
					}
					const row = { ...key, at: now, body: json(pass) };
					if (pass.wants === "effects") tx.put(wide, row);
					else tx.put(passes, row);
					return {};
				}, ctx),
			passStep: (
				{ machine, place, pass: id, to, reader: given, found: news, verdicts, unseen, unsearched, now },
				ctx,
			) =>
				self.tx(async (tx) => {
					const at = await passAt(tx, { machine, place, pass: id });
					if (at === undefined) return { stop: true };
					let pass = { ...(at.row.body as unknown as Pass), touched: now };
					// What was found counts, also when it arrives after a stop.
					for (const one of news as unknown as (Claimed & { kind?: string })[]) {
						const key = { machine, place, finding: one.id };
						if (await claimAt(tx, key)) continue;
						const row = { ...key, at: one.at, body: json(one) };
						if (one.kind === undefined) tx.put(found, row);
						else tx.put(reaches, row);
					}
					for (const { finding, check, again } of verdicts) {
						const held = await claimAt(tx, { machine, place, finding });
						if (held === undefined) continue;
						const one = held.row.body as unknown as Claimed;
						const same = (check as Check | undefined)?.same;
						const first = same === undefined ? undefined : await claimAt(tx, { machine, place, finding: same });
						const next: Claimed = {
							...one,
							...(check === undefined
								? {}
								: { check: checked(one, check as unknown as Check, json(first?.row.body)) }),
							...(again === undefined ? {} : { again: again as unknown as Claimed["again"] }),
						};
						held.put(json(next));
					}
					if (!LIVE(pass)) return { stop: true };
					const reader = given as unknown as Reader | undefined;
					if (reader !== undefined) {
						const there = pass.readers.some((r) => r.id === reader.id);
						const readers = there
							? pass.readers.map((r) => (r.id === reader.id ? { ...r, ...reader } : r))
							: [...pass.readers, reader];
						pass = { ...pass, readers };
					}
					if (unseen.length) pass = { ...pass, unseen: [...new Set([...pass.unseen, ...unseen])].slice(0, 30) };
					if (unsearched?.length)
						pass = {
							...pass,
							unsearched: [...new Set([...(pass.unsearched ?? []), ...unsearched])].slice(0, 30),
						};
					if (to !== undefined) pass = { ...pass, ...(to as unknown as Partial<Pass>) };
					at.put(json(pass));
					return { stop: pass.stopping === true };
				}, ctx),
			passStops: ({ machine, place, pass: id, now }, ctx) =>
				self.tx(async (tx) => {
					const held = await passAt(tx, { machine, place, pass: id });
					const pass = held?.row.body as unknown as Pass | undefined;
					if (held === undefined || !LIVE(pass)) return null;
					// Asked again, or nobody there to hear it: it is over as far as anybody can tell.
					const gone = pass!.stopping || now - pass!.touched > QUIET / 3;
					held.put(json(gone ? over(pass!, now) : { ...pass, stopping: true }));
					return null;
				}, ctx),
			decide: ({ machine, place, finding, does, note: given, now }, ctx) =>
				self.tx(async (tx) => {
					const claim = await claimAt(tx, { machine, place, finding });
					if (claim === undefined) return null;
					const { decided: was, note: before, ...one } = claim.row.body as unknown as Claimed;
					const held = before === undefined ? undefined : await tx.get(notes, { machine, note: before });
					const drop = () => {
						// Only while it is no more than what was kept: what went out, or was answered, stays.
						const note = held?.body as unknown as Note | undefined;
						if (note && note.messages.length === 1 && stateOf(note) === "draft" && !note.going)
							tx.delete(notes, { machine, note: before! });
					};
					const put = (next: Partial<Claimed>) => claim.put(json({ ...one, ...next }));
					switch (does) {
						case "keep": {
							if (held !== undefined) return null;
							const note = given as unknown as Note;
							tx.put(notes, { machine, note: note.id, place, at: now, body: json(note) });
							put({ decided: "kept", note: note.id });
							return null;
						}
						case "drop":
							drop();
							put({ decided: "dropped" });
							return null;
						case "done": {
							if (held !== undefined) {
								const note = { ...(held.body as unknown as Note), settled: true };
								tx.put(notes, { ...held, body: json(note) });
							}
							put({ decided: "done", ...(held ? { note: before } : {}) });
							return null;
						}
						case "undo":
							if (was === "done" && held !== undefined) {
								const { settled: __, ...note } = held.body as unknown as Note;
								tx.put(notes, { ...held, body: json(note) });
								put({ decided: "kept", note: before });
								return null;
							}
							drop();
							put({});
							return null;
					}
				}, ctx),
			loop: ({ place, machine }, ctx) =>
				self.tx(async (tx) => {
					const named = query(Loops).where((l) => eq(l.place, place));
					for await (const row of tx.rows(loops, named))
						if (machine === undefined || row.machine === machine) return { loop: row.body };
					return {};
				}, ctx),
			loopsOf: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const found = [];
					for await (const row of tx.rows(
						loops,
						query(Loops).where((l) => eq(l.session, session)),
					))
						found.push(row);
					return found.sort((a, b) => b.at - a.at).map((row) => row.body);
				}, ctx),
			begin: ({ machine, place, loop: first, round: given, text, data, expect, now }, ctx) =>
				self.tx(async (tx) => {
					const round = given as unknown as Round;
					const key = { machine, place, key: round.key };
					const again = await tx.get(rounds, key);
					if (again !== undefined) return { text: again.text, data: again.data, round: again.body };
					const loop = ((await tx.get(loops, { machine, place }))?.body ?? first) as unknown as Loop;
					if (loop.round !== expect || (loop.last !== undefined && !loop.last.arrived))
						return { refused: "another round was finished, or is on its way" };
					for (const id of round.notes) {
						const note = (await tx.get(notes, { machine, note: id }))?.body as unknown as Note | undefined;
						if (note === undefined || stateOf(note) !== "draft")
							return { refused: "the notes are not what they were" };
					}
					const next = { ...loop, last: round } as unknown as JsonValue;
					tx.put(loops, { machine, place, session: round.to.session, at: now, body: next });
					tx.put(rounds, { ...key, text, data, body: round as unknown as JsonValue });
					return { text, data, round: round as unknown as JsonValue };
				}, ctx),
			written: (key, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rounds, key);
					return row === undefined ? {} : { text: row.text, data: row.data };
				}, ctx),
			named: ({ machine, start }, ctx) =>
				self.tx(async (tx) => {
					// Ids are UUIDs, whose first eight characters stand before a dash.
					const some = query(Notes).where((n) => and(eq(n.machine, machine), prefix(n.note, start)));
					const found = [];
					for await (const row of tx.rows(notes, some)) found.push(row.note);
					return found.length === 1 ? { note: found[0]! } : {};
				}, ctx),
			arrived: ({ machine, place, key, now }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(loops, { machine, place });
					const loop = row?.body as unknown as Loop | undefined;
					if (row === undefined || loop?.last?.key !== key || loop.last.arrived) return null;
					const last: Round = { ...loop.last, arrived: true };
					for (const id of last.notes) {
						const held = await tx.get(notes, { machine, note: id });
						if (held === undefined) continue;
						const note = held.body as unknown as Note;
						const messages = note.messages.map(({ unsent, ...m }) => (unsent ? { ...m, round: last.round } : m));
						// Remarks on what was approved ask for nothing more.
						const body =
							last.verdict === "approved" ? { ...note, messages, settled: true } : { ...note, messages };
						tx.put(notes, { ...held, body: body as unknown as JsonValue });
					}
					const { nudged: _, ...rest } = loop;
					const body: Loop = {
						...rest,
						last,
						to: last.to,
						round: last.round,
						state: last.verdict === "approved" ? "approved" : "away",
					};
					tx.put(loops, { ...row, at: now, body: body as unknown as JsonValue });
					const sent = await tx.get(rounds, { machine, place, key });
					if (sent !== undefined) tx.put(rounds, { ...sent, body: last as unknown as JsonValue });
					return null;
				}, ctx),
			takeBack: ({ machine, place, key }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(loops, { machine, place });
					const loop = row?.body as unknown as Loop | undefined;
					if (row === undefined || loop?.last?.key !== key || loop.last.arrived) return null;
					const { last: _, ...body } = loop;
					tx.put(loops, { ...row, body: body as unknown as JsonValue });
					return null;
				}, ctx),
			going: ({ machine, note: id, key }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(notes, { machine, note: id });
					const note = row?.body as unknown as Note | undefined;
					if (row === undefined || note === undefined || stateOf(note) !== "draft") return {};
					if (note.going !== undefined) return { key: note.going };
					tx.put(notes, { ...row, body: { ...note, going: key } as unknown as JsonValue });
					return { key };
				}, ctx),
			asked: ({ machine, note: id, key }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(notes, { machine, note: id });
					const note = row?.body as unknown as Note | undefined;
					if (row === undefined || note?.going !== key) return null;
					const { going: _, ...rest } = note;
					const messages = note.messages.map(({ unsent, ...m }) => (unsent ? { ...m, asked: "ask" as const } : m));
					tx.put(notes, { ...row, body: { ...rest, messages } as unknown as JsonValue });
					return null;
				}, ctx),
			ready: ({ machine, place, loop: given, texts, now }, ctx) =>
				self.tx(async (tx) => {
					const loop = given as unknown as Loop;
					const ready = loop.ready!;
					const row = await tx.get(loops, { machine, place });
					const before = row?.body as unknown as Loop | undefined;
					// What was finished since it was asked for stands.
					const body =
						before === undefined ? loop : { ...before, state: "reading" as const, ready, title: loop.title };
					tx.put(loops, { machine, place, session: body.to.session, at: now, body: body as unknown as JsonValue });
					for (const { note: id, text } of texts) {
						const held = await tx.get(notes, { machine, note: id });
						const claim = ready.claims.find((c) => c.note === id);
						if (held === undefined || claim === undefined) continue;
						const { note: _, ...said } = claim;
						const note = held.body as unknown as Note;
						const messages = [...note.messages];
						const own = messages.at(-1)?.unsent ? messages.pop() : undefined;
						// Said better, it is said once.
						if (messages.at(-1)?.claim?.round === said.round) messages.pop();
						messages.push({ by: "model", text, claim: said }, ...(own ? [own] : []));
						tx.put(notes, { ...held, body: { ...note, messages } as unknown as JsonValue });
					}
					return null;
				}, ctx),
			touch: ({ machine, place, seen, nudge, also }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(loops, { machine, place });
					if (row === undefined) return {};
					let loop = row.body as unknown as Loop;
					let done: number | undefined;
					if (seen !== undefined && loop.ready?.at === seen)
						loop = { ...loop, ready: { ...loop.ready, seen: true } };
					if (nudge !== undefined && (loop.nudged ?? 0) === nudge) {
						loop = { ...loop, nudged: nudge + 1 };
						done = nudge;
					}
					if (also !== undefined) {
						const one = also as unknown as NonNullable<Loop["also"]>[number];
						loop = { ...loop, also: [...(loop.also ?? []).filter((a) => a.session !== one.session), one] };
					}
					tx.put(loops, { ...row, body: loop as unknown as JsonValue });
					return done === undefined ? {} : { done };
				}, ctx),
			former: ({ machine, place }, ctx) =>
				self.tx(async (tx) => {
					const kept = (await tx.get(former, { machine, place }))?.marks;
					const taken = (await tx.get(adopted, { machine, was: place }))?.taken;
					return { ...(kept === undefined ? {} : { kept }), ...(taken === undefined ? {} : { taken }) };
				}, ctx),
			adopt: ({ machine, place, was, repo, kept: given, taken: known, steps: ways, now }, ctx) =>
				self.tx(async (tx) => {
					const taken = (await tx.get(adopted, { machine, was }))?.taken;
					if (JSON.stringify(taken) !== JSON.stringify(known)) return null;
					const kept = given as unknown as Kept;
					const { notes: begun, more } = left(kept, taken as Taken | undefined);
					// One note may stand in several places, as an even earlier version copied them: each keeps its own.
					const other = (id: string) => `${id}~${was}`;
					for (const [i, note] of begun.entries()) {
						const same = await tx.get(notes, { machine, note: note.id });
						if (same?.place === place && JSON.stringify(same.body) === JSON.stringify(note)) continue;
						const id = same === undefined ? note.id : other(note.id);
						if ((await tx.get(notes, { machine, note: id })) !== undefined) continue;
						// Before all that is begun from now on, in the order they had.
						tx.put(notes, { machine, note: id, place, at: i, body: { ...note, id } as unknown as JsonValue });
					}
					for (const note of more) {
						const row =
							(await tx.get(notes, { machine, note: other(note.id) })) ??
							(await tx.get(notes, { machine, note: note.id }));
						// One removed since stays removed, and its namesake elsewhere is not the one.
						if (row === undefined || row.place !== place) continue;
						const body = row.body as unknown as Note;
						const messages = [...body.messages, ...note.messages];
						tx.put(notes, { ...row, body: { ...body, messages } as unknown as JsonValue });
					}
					for (const way of ways)
						if ((await tx.get(steps, { machine, repo, place, ...way })) === undefined)
							tx.put(steps, { machine, repo, place, ...way, at: now });
					tx.put(adopted, { machine, was, taken: takenOf(kept) as unknown as JsonValue });
					return null;
				}, ctx),
			notes: ({ machine, place }, ctx) =>
				self.tx(async (tx) => {
					const found = [];
					const ofPlace = query(Notes).where((n) => and(eq(n.place, place), eq(n.machine, machine)));
					for await (const row of tx.rows(notes, ofPlace)) found.push(row);
					return found.sort((a, b) => a.at - b.at).map((row) => row.body);
				}, ctx),
			note: ({ machine, note }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(notes, { machine, note });
					return row === undefined ? {} : { note: row.body, place: row.place };
				}, ctx),
			change: ({ machine, place, op: given, now }, ctx) =>
				self.tx(async (tx) => {
					const op = given as unknown as MarkOp;
					const key = { machine, note: op.note };
					const row = await tx.get(notes, key);
					const [body] = applyMark(row === undefined ? [] : [row.body as unknown as Note], op);
					if (body === undefined) {
						if (row !== undefined) tx.delete(notes, key);
						return {};
					}
					const at = row ?? { ...key, place, at: now };
					tx.put(notes, { ...at, body: body as unknown as JsonValue });
					return { place: at.place };
				}, ctx),
			steps: ({ machine, place, repo, paths }, ctx) =>
				self.tx(async (tx) => {
					const found = new Map<string, { path: string; from: string; to: string; place: string; at: number }>();
					const take = ({
						path,
						from,
						to,
						place,
						at,
					}: {
						path: string;
						from: string;
						to: string;
						place: string;
						at: number;
					}) => found.set(JSON.stringify([path, from, to, place]), { path, from, to, place, at });
					const own = query(Steps).where((s) => and(eq(s.place, place), eq(s.machine, machine), eq(s.repo, repo)));
					for await (const row of tx.rows(steps, own)) take(row);
					for (let i = 0; i < paths.length; i += 500) {
						const some = paths.slice(i, i + 500);
						const any = query(Steps).where((s) =>
							and(eq(s.machine, machine), eq(s.repo, repo), inArray(s.path, some)),
						);
						for await (const row of tx.rows(steps, any)) take(row);
					}
					return [...found.values()];
				}, ctx),
			read: ({ machine, place, repo, add, clear, now }, ctx) =>
				self.tx(async (tx) => {
					// As `cleared` of src/model/seen.ts.
					for (let i = 0; i < clear.length; i += 500)
						tx.deleteWhere(steps, (s) =>
							and(
								eq(s.machine, machine),
								eq(s.repo, repo),
								eq(s.place, place),
								inArray(s.path, clear.slice(i, i + 500)),
							),
						);
					for (const path of clear)
						tx.put(steps, { machine, repo, place, path, from: CLEARED, to: CLEARED, at: now });
					for (const way of add) tx.put(steps, { machine, repo, place, ...way, at: now });
					return null;
				}, ctx),
		};
	});
}

/** A pass that ended without its readers: what they found stands. */
const over = (pass: Pass, now: number): Pass => ({
	...pass,
	state: "stopped",
	ended: now,
	readers: pass.readers.map((r) => (r.state === "reading" || r.state === "waiting" ? { ...r, state: "stopped" } : r)),
});
/** One can only be the same as another that is there, and that is not itself the same as a third. */
function checked(one: Claimed, check: Check, first: JsonValue | undefined): Check {
	const { same: _, ...rest } = check;
	const other = first as unknown as Claimed | undefined;
	const kindOf = (c: Claimed) => (c as { kind?: string }).kind;
	return other && other.id !== one.id && !other.check?.same && kindOf(other) === kindOf(one)
		? { ...rest, same: other.id }
		: rest;
}
