// A person's own devices that take notifications (Web Push), as their pages hold them, the notifications agents send to
// the Pi's owner, with the hours they wait out, and the other ways to the owner a person sets up.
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
	opt,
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
/**
 * What Roam's app on an Android home screen has in front of every address. The app shows only what comes to a script under
 * it, and a tap opens the app only there; anything else is Chrome's.
 */
export const APP = "/pwa";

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

/** What the owner is asked for with it: nothing, or an answer they can give where it reaches them. */
export const Ask = oneOf("none", "approve", "yes_no", "reply");
export type Ask = Static<typeof Ask>;
/** What an agent sends. `call`: the tool call that says it; the same one again sends nothing. */
export const Tell = obj({ ...SAID, call: str(), ask: Ask });

const NoticesKindV1 = reachPlugin.thing("notices", {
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

/** The Pi's notifications: one, at Global, for every session's agents. */
export const NoticesKind = NoticesKindV1.evolve((e) =>
	e
		.addMethod(
			"tell",
			Tell,
			/** `by`: the way it went; empty while it waits. */
			obj({ state: oneOf("waiting", "sent", "failed", "nowhere"), due: int(), by: str() }),
		)
		.changeTick("notify", { gives: ["say", "tell"] }),
);
export type NoticesId = IdOf<typeof NoticesKind>;

/** The ways to the owner a person sets up; notifications on their devices are the one that needs none of this. */
export const ProviderName = oneOf("texts", "hark");
export type ProviderName = Static<typeof ProviderName>;
/** What a session reads before a message that came in by each. */
export const LABELS = { texts: "Text", hark: "Hark" } as const satisfies Record<ProviderName, string>;

/** Texted back when the answer to a text takes a while. A real reaction needs the Mac unlocked, Messages in front. */
export const ON_IT = "👀";

export const Channel = obj({
	/** `null`: not set up yet. */
	provider: nullable(ProviderName),
	/** The owner's own numbers and addresses, by which their texts are known. */
	from: arr(str()),
	/** What is wrong with it now; empty: nothing. */
	problem: str(),
	/** When something last came in, and went out; 0: never. */
	heard: int(),
	sent: int(),
});
export type Channel = Static<typeof Channel>;

/**
 * A way to the owner, for the sessions at and below its place. One for texts lives in the session the texts are for.
 * Only a person makes and sets one up: whose words come in by it count as theirs.
 */
export const ChannelKind = reachPlugin.thing("channel", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	input: obj({}),
	state: { channel: Channel },
	methods: {
		/** `from`: for texts; `address`: Hark's secret one, kept in the vault. */
		setUp: method(
			obj({
				provider: ProviderName,
				from: opt(arr(str({ min: 3, max: 200 }), { min: 1, max: 5 })),
				address: opt(str({ max: 500 })),
			}),
		),
	},
	ticks: {
		read: { label: messages.message("tickChannelRead"), gives: ["channel"], atLeast: viewer },
		edit: {
			label: messages.message("tickChannelEdit"),
			for: "people",
			gives: ["read", "setUp"],
			atLeast: editor,
		},
	},
});
export type ChannelId = IdOf<typeof ChannelKind>;
export const ChannelId = str<ChannelId>();
