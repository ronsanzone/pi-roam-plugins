// Notes and what was read, in Pi's own database: one row per place under review on a machine. The engine once kept them
// as files on that machine, a process per change, and two changes at once could lose one.
import { type FacetHost, json, method, obj, opt, type PiRoamPrincipal, str, unknown } from "@earendil-works/pi-roam/v1";
import { gneissPlugin } from "./plugin.ts";
import { applyMark, type MarkOp, type Marks } from "./src/model/marks.ts";

const At = { machine: str(), place: str() };

/** Checks no caller: `Reviews` does. */
export const MarksStore = gneissPlugin.local("marks", {
	version: 1,
	params: {},
	members: {
		/** Nothing: this place has no row yet, and what the engine has of it is to be taken over. */
		of: method(obj(At), obj({ marks: opt(unknown()) })),
		/** Keeps what the engine had, unless there is a row by now. */
		adopt: method(obj({ ...At, marks: unknown() })),
		/** One change, `MarkOp`, on what is there now; answers `Marks`. */
		change: method(obj({ ...At, op: unknown() }), unknown()),
	},
});

/** `marks`: `Marks` of src/model/marks.ts. */
const Rows = gneissPlugin.table("marks", {
	version: 1,
	columns: { ...At, marks: json(unknown(), { version: 1 }) },
	key: ["machine", "place"],
});

export function serveMarksStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MarksStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			of: (at, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, at);
					return row === undefined ? {} : { marks: row.marks };
				}, ctx),
			adopt: ({ marks, ...at }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, at)) === undefined) tx.put(rows, { ...at, marks });
					return null;
				}, ctx),
			change: ({ op, ...at }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(rows, at))?.marks as Marks | undefined;
					const marks = applyMark(now ?? { read: [], notes: [] }, op as MarkOp) as never;
					tx.put(rows, { ...at, marks });
					return marks;
				}, ctx),
		};
	});
}
