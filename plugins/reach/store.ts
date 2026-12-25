// The devices and this Roam's signing key. Server code of this plugin only: it checks no caller.
import {
	arr,
	eq,
	type FacetHost,
	int,
	json,
	method,
	nullable,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { Device, Subscription } from "./contract.ts";
import { reachPlugin } from "./plugin.ts";
import { generateVapidKeys } from "./push.ts";

/** The most devices a person keeps; the oldest goes when another comes. */
export const DEVICES_MAX = 10;
/** The one row of the signing key. */
export const SIGNING = "vapid";

const Row = obj({ id: str(), person: PersonId, subscription: Subscription, device: Device });
const Keys = obj({ publicKey: str(), privateKey: str() });

export const Devices = reachPlugin.local("devices", {
	version: 1,
	params: {},
	members: {
		of: queries(Row, { person: obj({ person: PersonId }) }),
		signing: queries(obj({ publicKey: str() }), { one: obj({ id: str() }) }),
		/** The signing key, made the first time it is asked for. */
		keys: method(obj({}), Keys),
		one: method(obj({ id: str(), person: PersonId }), nullable(Row)),
		add: method(Row, obj({ id: str() })),
		remove: method(obj({ id: str(), person: PersonId })),
		tried: method(obj({ id: str(), at: int(), status: int() })),
		all: method(obj({ person: PersonId }), arr(Row)),
	},
});

const Rows = reachPlugin.table("devices", {
	version: 1,
	columns: {
		id: str(),
		person: PersonId,
		subscription: json(Subscription, { version: 1 }),
		device: json(Device, { version: 1 }),
	},
	key: ["id"],
	indexes: { person: ["person"] },
});
const KeyRows = reachPlugin.table("keys", {
	version: 1,
	columns: { id: str(), keys: json(Keys, { version: 1 }) },
	key: ["id"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Devices, (_params, self) => {
		const rows = self.table(Rows);
		const keys = self.table(KeyRows);
		const ofPerson = ({ person }: { person: PersonId }) => query(Rows).where((row) => eq(row.person, person));
		return {
			of: self.queries(
				rows,
				{ map: (row) => row, reads: ["id", "person", "subscription", "device"] },
				{ person: ofPerson },
			),
			signing: self.queries(
				keys,
				{ map: ({ keys: { publicKey } }) => ({ publicKey }), reads: ["keys"] },
				{ one: ({ id }: { id: string }) => query(KeyRows).where((row) => eq(row.id, id)) },
			),
			keys: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(keys, { id: SIGNING });
					if (found !== undefined) return found.keys;
					const made = generateVapidKeys();
					tx.put(keys, { id: SIGNING, keys: made });
					return made;
				}, ctx),
			one: ({ id, person }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id });
					return row?.person === person ? row : null;
				}, ctx),
			add: (row, ctx) =>
				self.tx(async (tx) => {
					const theirs = [];
					for await (const each of tx.rows(rows, ofPerson(row))) theirs.push(each);
					// The same browser again: its row stays, with its new keys.
					const same = theirs.find((each) => each.subscription.endpoint === row.subscription.endpoint);
					if (same !== undefined) {
						tx.update(rows, { id: same.id }, { subscription: row.subscription });
						return { id: same.id };
					}
					const oldest = theirs.sort((a, b) => a.device.addedAt - b.device.addedAt)[0];
					if (theirs.length >= DEVICES_MAX && oldest !== undefined) tx.delete(rows, { id: oldest.id });
					tx.put(rows, row);
					return { id: row.id };
				}, ctx),
			remove: ({ id, person }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { id }))?.person === person) tx.delete(rows, { id });
					return null;
				}, ctx),
			tried: ({ id, at, status }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id });
					if (row === undefined) return null;
					// The push service says the device is gone: it was turned off there, or the app was removed.
					if (status === 404 || status === 410) tx.delete(rows, { id });
					else tx.update(rows, { id }, { device: { ...row.device, last: { at, status } } });
					return null;
				}, ctx),
			all: ({ person }, ctx) =>
				self.tx(async (tx) => {
					const found = [];
					for await (const row of tx.rows(rows, ofPerson({ person }))) found.push(row);
					return found;
				}, ctx),
		};
	});
}
