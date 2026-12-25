// A person's own devices that take notifications (Web Push), as their pages hold them.
import { arr, int, method, nullable, obj, PersonId, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { reachPlugin } from "./plugin.ts";

/** What a browser gives for one device: where to send, and the keys only it can read with. */
export const Subscription = obj({
	endpoint: str({ min: 1, max: 2_000 }),
	keys: obj({ p256dh: str({ min: 1, max: 200 }), auth: str({ min: 1, max: 100 }) }),
});
export type Subscription = Static<typeof Subscription>;

export const Device = obj({
	id: str(),
	label: str(),
	addedAt: int(),
	/** How the last send to it went: when, and the push service's status (0: it wasn't reached). */
	last: nullable(obj({ at: int(), status: int() })),
});
export type Device = Static<typeof Device>;

/** The signed-in person's devices. */
export const MyDevices = reachPlugin.remote("my-devices", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: {
		/** The key this Roam signs its sends with; empty until it is made. */
		publicKey: str(),
		devices: arr(Device),
	},
	methods: {
		/** Adds this device, or takes its new keys; answers its id. */
		add: method(obj({ subscription: Subscription, label: str({ max: 100 }) }), obj({ id: str() })),
		remove: method(obj({ id: str() })),
		/** Sends a test to a device in `seconds`. */
		test: method(obj({ id: str(), seconds: int({ min: 0, max: 60 }) })),
	},
});

/** Where the script that shows notifications is served, and all it controls: none of Roam's pages. */
export const WORKER_SCOPE = "/x/ronsanzone.reach/";
export const WORKER_PATH = `${WORKER_SCOPE}worker.js`;
