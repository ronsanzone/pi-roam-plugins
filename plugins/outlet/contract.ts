// The outlet's contract for every host: the app a session talks to, the worker's model call, the server's
// events from it, and the pairing card's waiting apps.
import {
	arr,
	bool,
	type JsonValue,
	method,
	num,
	obj,
	oneOf,
	opt,
	type Schema,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { outletPlugin } from "./plugin.ts";

/** Any JSON value; a tool's parameters are a JSON Schema, kept as JSON. */
const Json = unknown() as unknown as Schema<JsonValue>;

/** A tool an app offers: its name, description and JSON Schema for its arguments. */
export const ToolSpec = obj({
	name: str({ min: 1, max: 200 }),
	description: str(),
	parameters: Json,
});

/** A tool an app offers (see `ToolSpec`). */
export type ToolSpec = Static<typeof ToolSpec>;

/** One app tool's answer: `ok` is the app's answer (a string or any JSON value, absent for done), `error` a failure. */
export const AppAnswer = obj({ ok: opt(Json), error: opt(str()) });

/** One app tool's answer (see `AppAnswer`). */
export type AppAnswer = Static<typeof AppAnswer>;

/** What an app's connection gives a session's agents: its tools while it is connected. */
export const AppStateFields = {
	app: str(),
	connected: bool(),
	tools: arr(ToolSpec),
};

/** The state of one session's outlet thing (see `AppStateFields`). */
export const AppState = obj(AppStateFields);

/** The state of one session's outlet thing (see `AppState`). */
export type AppState = Static<typeof AppState>;

/**
 * The outlet of one session, made in it at the first hello: the app connected now, and its tools. Held by the
 * session's agents with `use` while they are Editors there; `call` asks the app one of them, answered by its `result`.
 */
export const OutletKind = outletPlugin.thing("app", {
	version: 1,
	state: AppStateFields,
	methods: {
		/** Calls the app's tool `tool` with `args`: the app's `result`, carrying `ok` and/or `error` whole. */
		call: method(obj({ tool: str(), args: unknown() }), AppAnswer),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["app", "connected", "tools"],
			atLeast: viewer,
		},
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "call"],
			atLeast: viewer,
		},
	},
	input: obj({ app: str() }),
});

/** A waiting pair, as the card shows it. `login`: who asks over Tailscale, "" on this machine. */
export const PairWaiting = obj({ pair: str(), app: str(), code: str(), login: str() });

/** A waiting pair (see `PairWaiting`). */
export type PairWaiting = Static<typeof PairWaiting>;

/** Owners see the waiting pairs and allow or refuse one. */
export const Pairing = outletPlugin.remote("pairing", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { waiting: arr(PairWaiting) },
	methods: {
		allow: method(obj({ pair: str() })),
		refuse: method(obj({ pair: str() })),
	},
});

/** One complete's input, from the server to the session's worker. */
export const CompleteInput = obj({
	id: str({ min: 1, max: 200 }),
	system: str(),
	content: str(),
	tool: opt(obj({ name: str({ min: 1, max: 200 }), description: str(), parameters: Json })),
	model: opt(obj({ provider: str(), model: str() })),
	thinking: opt(ThinkingLevel),
});

/** One complete's input (see `CompleteInput`). */
export type CompleteInput = Static<typeof CompleteInput>;

/** The session's worker: a model call without the agent, and stopping it. */
export const OutletSession = outletPlugin.remote("session", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		complete: method(CompleteInput),
		stop: method(obj({ id: str() })),
		/**
		 * Waits until the worker's settings have this model and its definition is ready (after a `model` message); with
		 * `anywhere`, any of the settings' model choices counts, not only the main conversation's.
		 */
		model: method(obj({ provider: str(), model: str(), thinking: ThinkingLevel, anywhere: opt(bool()) })),
	},
	ticks: { use: { gives: ["complete", "stop", "model"] } },
});

/** What the worker's complete task tells the server as it runs. */
export const OutletEvents = outletPlugin.remote("events", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		delta: method(obj({ id: str(), kind: oneOf("text", "thinking", "args"), text: str() })),
		done: method(obj({ id: str(), text: opt(str()), args: opt(unknown()), cost: opt(num()) })),
		failed: method(obj({ id: str(), why: str() })),
	},
});

/** The pair and socket routes' paths (under `/x/ronsanzone.outlet/`). */
export const PAIR_PATH = outletPlugin.route("pair");
export const SOCKET_PATH = outletPlugin.route("socket");
