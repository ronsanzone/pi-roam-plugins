/// <reference lib="esnext.temporal" />
// The notifications agents sent and the quiet hours. Server code of this plugin only: it checks no caller.
import {
	arr,
	eq,
	evolveTable,
	type FacetHost,
	int,
	json,
	method,
	nullable,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { Ask, Notice, Quiet } from "./contract.ts";
import { reachPlugin } from "./plugin.ts";
import { HOUR, HOURLY } from "./rules.ts";

/** Every row's kind: what the list in time's order is of. */
const NOTICE = { kind: "notice" };
/** The notifications kept. */
const KEPT = 100;
/** The one row of the settings. */
export const SETTINGS = "settings";
const zone = () => Temporal.Now.timeZoneId();
export const DEFAULT_QUIET = (): Quiet => ({ on: true, from: "22:00", to: "07:00", zone: zone() });

/** A notification with what it asks for. */
const Kept = obj({ notice: Notice, ask: Ask });
const Settings = obj({ id: str(), quiet: Quiet });

export const Notices = reachPlugin.local("notices-store", {
	version: 1,
	params: {},
	members: {
		log: queries(Notice, { newest: obj({ kind: str() }) }),
		settings: queries(Settings, { one: obj({ id: str() }) }),
		quiet: method(obj({}), Quiet),
		setQuiet: method(Quiet),
		/** Keeps a new one; `null`: its session said too much this hour. One known already is answered as it is. */
		add: method(Kept, nullable(Notice)),
		waiting: method(obj({}), arr(Kept)),
		put: method(Notice),
		/** For tests: what a session said. */
		of: method(obj({ session: SessionId }), arr(Notice)),
	},
});

const RowsV1 = reachPlugin.table("notices", {
	version: 1,
	columns: { id: str(), kind: str(), at: int(), notice: json(Notice, { version: 1 }) },
	key: ["id"],
	indexes: { by_at: ["kind", "at"] },
});
const Rows = evolveTable(RowsV1, (t) => t.add("ask", str({ default: "none" })));
const SettingRows = reachPlugin.table("settings", {
	version: 1,
	columns: { id: str(), quiet: json(Quiet, { version: 1 }) },
	key: ["id"],
});

export function serveNotices(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Notices, (_params, self) => {
		const rows = self.table(Rows);
		const settings = self.table(SettingRows);
		const newest = ({ kind }: { kind: string }) =>
			query(Rows)
				.where((row) => eq(row.kind, kind))
				.orderBy((row) => row.at, "desc");
		type Ctx = Parameters<typeof self.tx>[1];
		const all = (ctx: Ctx) =>
			self.tx(async (tx) => {
				const found = [];
				for await (const { notice, ask } of tx.rows(rows, newest(NOTICE))) found.push({ notice, ask: ask as Ask });
				return found;
			}, ctx);
		return {
			log: self.queries(rows, { map: ({ notice }) => notice, reads: ["notice"] }, { newest }),
			settings: self.queries(
				settings,
				{ map: (row) => row, reads: ["id", "quiet"] },
				{ one: ({ id }: { id: string }) => query(SettingRows).where((row) => eq(row.id, id)) },
			),
			quiet: (_args, ctx) =>
				self.tx(async (tx) => (await tx.get(settings, { id: SETTINGS }))?.quiet ?? DEFAULT_QUIET(), ctx),
			setQuiet: (quiet, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(settings, { id: SETTINGS })) === undefined) tx.put(settings, { id: SETTINGS, quiet });
					else tx.update(settings, { id: SETTINGS }, { quiet });
					return null;
				}, ctx),
			add: ({ notice, ask }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(rows, { id: notice.id });
					if (known !== undefined) return known.notice;
					let count = 0;
					let lately = 0;
					for await (const row of tx.rows(rows, newest(NOTICE))) {
						if (row.notice.session === notice.session && row.at > notice.at - HOUR) lately++;
						if (++count >= KEPT && row.notice.state !== "waiting") tx.delete(rows, { id: row.id });
					}
					if (lately >= HOURLY) return null;
					tx.put(rows, { id: notice.id, kind: "notice", at: notice.at, notice, ask });
					return notice;
				}, ctx),
			waiting: async (_args, ctx) => (await all(ctx)).filter(({ notice }) => notice.state === "waiting"),
			put: (notice, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { id: notice.id })) !== undefined)
						tx.update(rows, { id: notice.id }, { notice });
					return null;
				}, ctx),
			of: async ({ session }, ctx) =>
				(await all(ctx)).flatMap(({ notice }) => (notice.session === session ? [notice] : [])),
		};
	});
}
