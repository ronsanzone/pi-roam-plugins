// Notes and what was read, in Pi's own database: a row per note, and one per step of a file somebody read. Version 0.1
// kept both of a place in one piece (`marks`). That table is read and never written, so the earlier version finds all
// it had; what it adds when it runs again is taken over the next time.
import {
	and,
	arr,
	eq,
	type FacetHost,
	inArray,
	int,
	type JsonValue,
	json,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	query,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { gneissPlugin } from "./plugin.ts";
import { applyMark, type Kept, left, type MarkOp, type Note, type Taken, takenOf } from "./src/model/marks.ts";
import { CLEARED } from "./src/model/seen.ts";

const At = { machine: str(), place: str() };
const Way = { path: str(), from: str(), to: str() };

/** Checks no caller: `Reviews` does. */
export const MarksStore = gneissPlugin.local("marks", {
	version: 2,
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
		/** `Step`s of these files in any review, and all of this one's. */
		steps: method(obj({ ...At, repo: str(), paths: arr(str()) }), arr(obj({ ...Way, place: str(), at: int() }))),
		/** `clear`: files that are unread again in this review, and in no other. */
		read: method(obj({ ...At, repo: str(), add: arr(obj(Way)), clear: arr(str()), now: int() })),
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

export function serveMarksStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MarksStore, (_params, self) => {
		const former = self.table(Former);
		const adopted = self.table(Adopted);
		const notes = self.table(Notes);
		const steps = self.table(Steps);
		return {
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
