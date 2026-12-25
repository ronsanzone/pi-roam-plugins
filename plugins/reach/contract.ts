// A person's own devices that take notifications (Web Push), as their pages hold them, and the notifications agents send
// to the Pi's owner, with the hours they wait out.
import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nullable,
	obj,
	oneOf,
	PersonId,
	Server,
	SessionId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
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

/** Hours in which only what can't wait is sent: `from` to `to`, wall-clock times in `zone`, over midnight too. */
const Time = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });
export const Quiet = obj({ on: bool(), from: Time, to: Time, zone: str({ min: 1, max: 100 }) });
export type Quiet = Static<typeof Quiet>;

/**
 * A notification an agent sent.
 * - `waiting`: for the quiet hours' end, or to be tried again; `sent`: a push service took it for at least one device.
 * - `failed`: given up on; `nowhere`: the owner had no device on.
 */
export const Notice = obj({
	id: str(),
	session: SessionId,
	title: str(),
	text: str(),
	urgency: oneOf("normal", "now"),
	state: oneOf("waiting", "sent", "failed", "nowhere"),
	at: int(),
	/** When it is tried next, while it waits. */
	due: int(),
	tries: int(),
	/** When it was sent. */
	sent: nullable(int()),
});
export type Notice = Static<typeof Notice>;

const SAID = {
	title: str({ min: 1, max: 80 }),
	text: str({ min: 1, max: 500 }),
	urgency: oneOf("normal", "now"),
};

/** The Pi's notifications: one, at Global, for every session's agents. */
export const NoticesKind = reachPlugin.thing("notices", {
	version: 1,
	seed: { name: "Notifications", input: {} },
	input: obj({}),
	state: { quiet: Quiet, log: arr(Notice) },
	methods: {
		/** `call`: the tool call that says it; the same one again sends nothing. */
		say: method(
			obj({ ...SAID, call: str() }),
			obj({ state: oneOf("waiting", "sent", "failed", "nowhere"), due: int() }),
		),
		setQuiet: method(Quiet),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["quiet", "log"], atLeast: editor },
		notify: { label: messages.message("tickSay"), for: "agents", gives: ["say"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setQuiet"], atLeast: editor },
	},
});
export type NoticesId = IdOf<typeof NoticesKind>;
