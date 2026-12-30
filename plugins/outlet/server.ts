// The outlet on the server: pairing routes, the app socket, one session per app and folder, the app's tools on that
// session's outlet thing, and the bridge between the socket and the session's worker.
import { randomInt, randomUUID } from "node:crypto";
import { basename } from "node:path";
import {
	type Admit,
	allow,
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	eq,
	type FacetHost,
	forbidden,
	type Host,
	invalid,
	isChordError,
	type JsonValue,
	json,
	listOf,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Reference,
	reportError,
	SessionId,
	type Static,
	sessionOf,
	str,
	type ThingId,
	union,
	until,
	uuidv7,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	INPUT_ENTRY,
	inputAuthor,
	type ModelChoice,
	THINKING_LEVELS,
	type ThinkingLevel,
} from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	admitOwner,
	callerKey,
	Http,
	type HttpRequest,
	type HttpResponse,
	makeThing,
	makeWorkspace,
	OneThing,
	ServerRuntime,
	SessionAccess,
	Things,
	thingServer,
	type WebSocketHandle,
} from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	AgentConversation,
	AgentKind,
	ROOT_MAIN,
	SessionControl,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	type AppAnswer,
	AppState,
	type AppState as AppStateValue,
	OutletEvents,
	OutletKind,
	OutletSession,
	PAIR_PATH,
	Pairing,
	PairWaiting,
	SOCKET_PATH,
} from "./contract.ts";
import { outletPlugin } from "./plugin.ts";

type Scope = Ctx<PiRoamPrincipal>;

/** Five minutes: a waiting pair is gone after this, and its card with it. */
export const PAIR_MS = 5 * 60_000;

/** How long an app has to answer a `call` with its `result`. */
export const CALL_TIMEOUT_MS = 20_000;

/** The time an app has to answer: 20 s, or `OUTLET_CALL_TIMEOUT_MS` in tests. */
function callTimeoutMs(): number {
	const configured = Number(process.env.OUTLET_CALL_TIMEOUT_MS);
	return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : CALL_TIMEOUT_MS;
}

/** A duration as a short text: `20 s`, or `150 ms` below a second. */
function durationText(ms: number): string {
	return ms >= 1000 ? `${Number((ms / 1000).toFixed(2))} s` : `${ms} ms`;
}

const DISCONNECTED: AppStateValue = { app: "", connected: false, tools: [] };

/** A stored session row: one person's session for an app and folder. */
const SessionRecord = obj({
	person: PersonId,
	app: str(),
	folder: str(),
	machine: str(),
	session: SessionId,
	thing: str(),
});

/** A stored session row (see `SessionRecord`). */
type SessionRecord = Static<typeof SessionRecord>;

const AppsTable = outletPlugin.table("apps", {
	version: 1,
	columns: { session: SessionId, state: json(AppState, { version: 1 }) },
	key: ["session"],
});

const SessionsTable = outletPlugin.table("sessions", {
	version: 1,
	columns: {
		person: PersonId,
		app: str(),
		folder: str(),
		machine: str(),
		session: SessionId,
		thing: str(),
	},
	key: ["person", "app", "folder"],
});

const OutletStore = outletPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		find: method(obj({ person: PersonId, app: str(), folder: str() }), union([SessionRecord, nul()])),
		save: method(SessionRecord),
		apps: queries(AppState, { one: obj({ session: SessionId }) }),
		setApp: method(obj({ session: SessionId, state: AppState })),
	},
});

const PairingStore = outletPlugin.local("pairing-store", {
	version: 1,
	params: {},
	members: {
		waiting: arr(PairWaiting),
		set: method(obj({ waiting: arr(PairWaiting) })),
	},
});

const SignInsOfPerson = outletPlugin.local("sign-ins-of-person", {
	version: 1,
	params: { person: PersonId },
	members: {
		ids: listOf(str()),
	},
});

/** A waiting pair in memory. */
type Pair = {
	readonly pair: string;
	readonly app: string;
	/** The device it runs on, by its own word, and who Tailscale says asks; both "" on this machine. */
	readonly device: string;
	readonly login: string;
	readonly code: string;
	readonly expiresAt: number;
	state: "waiting" | "allowed" | "refused";
	token?: string;
	timer?: ReturnType<typeof setTimeout>;
};

/** What a socket's hello said of its app. */
type SocketApp = {
	readonly app: string;
	readonly version: string;
	readonly folder: string;
	readonly tools: readonly { readonly name: string; readonly description: string; readonly parameters: JsonValue }[];
	readonly session: SessionId;
	readonly person: PersonId;
	readonly personName: string;
};

type CompleteCall = {
	readonly id: string;
	readonly kind: "complete";
	readonly socket: WebSocketHandle;
	readonly session: SessionId;
	finished: boolean;
};

type AskCall = {
	readonly id: string;
	readonly kind: "ask";
	readonly socket: WebSocketHandle;
	readonly session: SessionId;
	finished: boolean;
	close: () => void;
};

type Call = CompleteCall | AskCall;

type SessionOut = {
	readonly sockets: Map<WebSocketHandle, SocketApp>;
	readonly calls: Map<string, Call>;
};

type PendingAppCall = {
	readonly socket: WebSocketHandle;
	resolve(result: AppAnswer): void;
};

type SocketState = {
	app?: SocketApp;
};

type Proposal = { provider: string; model: string };

type ViewEntry = { id: number; kind: string; data?: unknown; model?: readonly unknown[] };
type ViewValue = { entries: readonly ViewEntry[]; docs: Readonly<Record<string, unknown>> };
type LiveView = {
	run?: unknown;
	generation?: { message?: unknown };
	runFailure?: { reason?: string; detail?: string };
};
type AskWatch = {
	readonly value: unknown;
	start(
		listener: (
			call:
				| { readonly kind: "value"; readonly value: unknown }
				| { readonly kind: "failed"; readonly error: unknown },
		) => void | Promise<void>,
	): void;
	stop(): Promise<unknown>;
};

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether `address` is a loopback peer. */
export function isLoopbackAddress(address: string | undefined): boolean {
	if (address === undefined) return false;
	const plain = address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
	return plain === "::1" || plain === "::ffff:7f00:1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(plain);
}

/**
 * Who may ask to pair: a program on this machine, or one on the owner's tailnet. The latter comes through
 * `tailscale serve`, which reaches Pi over loopback at the machine's ts.net name and says who signed in to Tailscale
 * there (it drops such a header from outside, and sends none for Funnel's public requests). A relay's never pair.
 */
export function pairFrom(
	request: Pick<HttpRequest, "provenance" | "remoteAddress" | "headers">,
): { readonly kind: "here" } | { readonly kind: "tailnet"; readonly login: string } | undefined {
	if (!isLoopbackAddress(request.remoteAddress)) return undefined;
	if (request.provenance.kind === "local") return { kind: "here" };
	if (request.provenance.kind !== "remote") return undefined;
	if (!request.provenance.host.replace(/:\d+$/, "").endsWith(".ts.net")) return undefined;
	const login = request.headers.get("tailscale-user-login")?.trim() ?? "";
	return login === "" ? undefined : { kind: "tailnet", login: login.slice(0, 200) };
}

/** A device's name as an app gives it, or "" on Pi's own machine. */
function deviceName(raw: unknown): string {
	return typeof raw === "string" ? raw.trim().slice(0, 100) : "";
}

/** A folder as sessions are kept by: the same path on another device is another folder. */
function folderKey(device: string, folder: string): string {
	return device === "" ? folder : `${device}:${folder}`;
}

/** What a waiting pair and its sign-in go by: an app on another device is another one. */
function subjectOf({ app, device }: { readonly app: string; readonly device: string }): string {
	return device === "" ? app : `${app} on ${device}`;
}

function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (isChordError(error)) return error.message;
	return String(error);
}

/** A close reason within the WebSocket frame's bound. */
function reasonOf(text: string): string {
	return text.length <= 120 ? text : `${text.slice(0, 117)}...`;
}

/** What an assistant message or partial holds as text. */
function messageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((part) => (isObject(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []))
		.join("");
}

/** A call's short detail, as the app shows it: its first short string argument, else compact JSON. */
function shortDetail(args: unknown): string {
	if (typeof args === "string") return args.length <= 120 ? args : `${args.slice(0, 117)}...`;
	if (isObject(args)) {
		const short = Object.values(args).find(
			(value): value is string => typeof value === "string" && value.trim() !== "" && value.length <= 120,
		);
		if (short !== undefined) return short;
	}
	let json: string;
	try {
		json = JSON.stringify(args ?? {});
	} catch {
		json = "";
	}
	return json.length <= 120 ? json : `${json.slice(0, 117)}...`;
}

/** Dollars a conversation view has spent so far (`pi.usage`, models and tools summed). */
function totalCost(view: ViewValue | null): number {
	const usage = view?.docs["pi.usage"];
	if (!isObject(usage)) return 0;
	let total = 0;
	for (const bucket of ["models", "tools"]) {
		const rows = usage[bucket];
		if (!isObject(rows)) continue;
		for (const row of Object.values(rows)) {
			if (!isObject(row) || !isObject(row.cost)) continue;
			if (typeof row.cost.total === "number") total += row.cost.total;
		}
	}
	return total;
}

/** Whether `entry` is the person's input `text` placed after `frontier`. */
function isOurInput(entry: ViewEntry, frontier: number, person: PersonId, text: string): boolean {
	if (entry.id <= frontier || entry.kind !== INPUT_ENTRY) return false;
	const author = inputAuthor(entry as never);
	if (author === undefined || author.kind !== "person" || author.person !== person) return false;
	const message = entry.model?.[0];
	if (!isObject(message)) return false;
	const content = message.content;
	if (typeof content === "string") return content.includes(text);
	if (!Array.isArray(content)) return false;
	return content.some(
		(part) =>
			isObject(part) &&
			part.type === "text" &&
			typeof part.text === "string" &&
			(part.text === text || part.text.includes(text)),
	);
}

function firstOffered(rows: readonly ProviderRows[]): ModelChoice | null {
	const row = rows.findLast((each) => each.models.length > 0);
	const info = row?.models[0];
	return row === undefined || info === undefined
		? null
		: {
				provider: row.provider as never,
				model: info.model as never,
				thinking: "medium" as ThinkingLevel,
			};
}

function choiceOffered(rows: readonly ProviderRows[], choice: { provider: string; model: string }): boolean {
	const row = rows.find((each) => each.provider === choice.provider);
	return row?.models.some((info) => info.model === choice.model) === true;
}

function nameOfModel(rows: readonly ProviderRows[], choice: { provider: string; model: string }): string {
	const row = rows.find((each) => each.provider === choice.provider);
	const info = row?.models.find((each) => each.model === choice.model);
	return info?.name ?? choice.model;
}

function isThinkingLevel(value: unknown): value is ThinkingLevel {
	return typeof value === "string" && (THINKING_LEVELS as readonly string[]).includes(value);
}

/** The admission of `OutletEvents`: its session's worker, and the server. */
const admitWorker: Admit<typeof OutletEvents, PiRoamPrincipal> = ({ session }, principal) =>
	constant(
		principal.kind === "server" || (principal.kind === "worker" && principal.session === session)
			? allow({})
			: deny("outlet: only its session's worker tells its events"),
	);

/** Opens the session's agent thing as `ctx`'s person; releases both references. */
async function withAgent<T>(
	session: SessionId,
	ctx: Scope,
	fn: (agent: Reference<typeof AgentKind.contract>) => Promise<T>,
): Promise<T> {
	const principal = ctx.principal;
	if (principal === undefined) throw forbidden("outlet: no caller");
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	try {
		const answer = await until(access.answer, (value) => value !== undefined, ctx);
		if (answer === null) throw forbidden("outlet: this session is not yours");
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
		try {
			return await fn(agent);
		} finally {
			agent.release();
		}
	} finally {
		access.release();
	}
}

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	let rootHost: Host<PiRoamPrincipal> | undefined;
	const root = <T>(fn: (ctx: Scope) => Promise<T>, ctx: Context = BACKGROUND_CONTEXT): Promise<T> => {
		if (rootHost === undefined) throw new Error("outlet: the server is not ready");
		return rootHost.root(fn as never, ctx) as Promise<T>;
	};
	const offeredModels = async (workspace: WorkspaceId, agents: "own" | "new"): Promise<ProviderRows[]> =>
		root(async (server) => {
			const list = await server.get(SessionModels, { workspace, agents });
			try {
				await until(list.complete, (complete) => complete, server);
				const call = list as unknown as {
					list(args: object, ctx: Context): Promise<ProviderRows[]>;
				};
				return await call.list({}, server);
			} finally {
				list.release();
			}
		});
	const sessionWorker = async (server: Scope, session: SessionId) => {
		const ref = await server.get(OutletSession, { session });
		const use = withTicks(ref, "use");
		if (use === undefined) throw forbidden("outlet: no use of this session's worker");
		return use;
	};
	const pairs = new Map<string, Pair>();
	const waitingByApp = new Map<string, string>();
	const sessions = new Map<SessionId, SessionOut>();
	const socketStates = new Map<WebSocketHandle, SocketState>();
	const appCalls = new Map<string, PendingAppCall>();
	const ensuring = new Map<string, Promise<SessionRecord>>();

	const sessionOut = (session: SessionId): SessionOut => {
		let out = sessions.get(session);
		if (out === undefined) {
			out = { sockets: new Map(), calls: new Map() };
			sessions.set(session, out);
		}
		return out;
	};

	const send = (socket: WebSocketHandle, frame: Record<string, unknown>): void => {
		if (socket.readyState !== socket.OPEN) return;
		try {
			socket.send(JSON.stringify(frame));
		} catch {
			// The socket went meanwhile.
		}
	};

	/** A frame's usable id: a non-empty string, or a finite number as its string. */
	const frameId = (raw: unknown): string | undefined => {
		if (!isObject(raw)) return undefined;
		if (typeof raw.id === "string" && raw.id.trim() !== "") return raw.id;
		if (typeof raw.id === "number" && Number.isFinite(raw.id)) return String(raw.id);
		return undefined;
	};

	/** The id a failed frame gives back: the frame's id as a string or number as a string, else "". */
	const failedId = (raw: unknown): string => {
		if (!isObject(raw)) return "";
		if (typeof raw.id === "string") return raw.id;
		if (typeof raw.id === "number" && Number.isFinite(raw.id)) return String(raw.id);
		return "";
	};

	/** Answers a frame that cannot be used, saying what is wrong in one sentence. */
	const failFrame = (socket: WebSocketHandle, raw: unknown, why: string): void => {
		send(socket, { t: "failed", id: failedId(raw), why });
	};

	const clearPairTimer = (pair: Pair): void => {
		if (pair.timer !== undefined) clearTimeout(pair.timer);
		pair.timer = undefined;
	};

	const publishWaiting = async (): Promise<void> => {
		const now = Date.now();
		const waiting = [...pairs.values()]
			.filter((pair) => pair.state === "waiting" && pair.expiresAt > now)
			.map((each) => ({ pair: each.pair, app: subjectOf(each), code: each.code, login: each.login }));
		await root(async (root) => {
			const store = await root.get(PairingStore, {});
			try {
				await store.set({ waiting }, root);
			} finally {
				store.release();
			}
		}, BACKGROUND_CONTEXT);
	};

	const dropPair = (id: string): void => {
		const pair = pairs.get(id);
		if (pair === undefined) return;
		clearPairTimer(pair);
		pairs.delete(id);
		if (pair.state === "waiting" && waitingByApp.get(subjectOf(pair)) === id) waitingByApp.delete(subjectOf(pair));
	};

	const expirePair = async (id: string): Promise<void> => {
		const pair = pairs.get(id);
		if (pair === undefined || pair.state !== "waiting") return;
		dropPair(id);
		await publishWaiting().catch((error: unknown) =>
			reportError("outlet: publishing waiting pairs", error, BACKGROUND_CONTEXT),
		);
	};

	const settlePair = async (pair: Pair, state: "allowed" | "refused", token?: string): Promise<void> => {
		pair.state = state;
		pair.token = token;
		clearPairTimer(pair);
		if (waitingByApp.get(subjectOf(pair)) === pair.pair) waitingByApp.delete(subjectOf(pair));
		// A resolved pair answers one poll, then stays only until this timer clears it if never polled.
		pair.timer = setTimeout(() => dropPair(pair.pair), PAIR_MS);
		pair.timer.unref?.();
		await publishWaiting();
	};

	const publishSessionApp = async (session: SessionId): Promise<void> => {
		const out = sessions.get(session);
		const active = out === undefined ? undefined : [...out.sockets.values()].at(-1);
		const next: AppStateValue = {
			app: active?.app ?? "",
			connected: active !== undefined,
			tools: active === undefined ? [] : [...active.tools],
		};
		await root(async (server) => {
			const store = await server.get(OutletStore, {});
			try {
				await store.setApp({ session, state: next }, server);
			} finally {
				store.release();
			}
		}, BACKGROUND_CONTEXT);
	};

	const callApp = (
		session: SessionId,
		tool: string,
		args: unknown,
		ctx: Context,
		timeoutMs: number = callTimeoutMs(),
	): Promise<AppAnswer> =>
		new Promise((resolve) => {
			const out = sessions.get(session);
			if (out === undefined || out.sockets.size === 0) {
				resolve({ error: "No app is connected to this session." });
				return;
			}
			const entries = [...out.sockets.entries()];
			const picked = entries.findLast(([, app]) => app.tools.some((each) => each.name === tool)) ?? entries.at(-1);
			if (picked === undefined) {
				resolve({ error: "No app is connected to this session." });
				return;
			}
			const [socket, app] = picked;
			if (!app.tools.some((each) => each.name === tool)) {
				resolve({ error: `The app ${app.app} offers no tool ${tool}.` });
				return;
			}
			if (socket.readyState !== socket.OPEN) {
				resolve({ error: "The app disconnected." });
				return;
			}
			const callId = uuidv7();
			let settled = false;
			let timer: ReturnType<typeof setTimeout> | undefined;
			const finish = (result: AppAnswer): void => {
				if (settled) return;
				settled = true;
				if (timer !== undefined) clearTimeout(timer);
				ctx.abortSignal?.removeEventListener("abort", onAbort);
				appCalls.delete(callId);
				resolve(result);
			};
			const onAbort = (): void => finish({ error: "The call was stopped." });
			timer = setTimeout(
				() => finish({ error: `The app did not answer ${tool} within ${durationText(timeoutMs)}.` }),
				timeoutMs,
			);
			ctx.abortSignal?.addEventListener("abort", onAbort, { once: true });
			appCalls.set(callId, { socket, resolve: (result) => finish(result) });
			try {
				send(socket, { t: "call", call: callId, name: tool, args });
			} catch {
				finish({ error: "The app disconnected." });
			}
		});

	const sessionLive = async (session: SessionId, ctx: Scope): Promise<boolean> => {
		const things = await ctx.get(Things, {});
		try {
			const [state] = await things.archivedOf({ workspaces: [session] }, ctx);
			return state?.archived === false;
		} finally {
			things.release();
		}
	};

	const deviceOf = async (ctx: Scope): Promise<MachineId> => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		try {
			const device = await until(one.thing, (value) => value !== "", ctx);
			if (device === "") throw forbidden("outlet: no machine on this Pi");
			return device as MachineId;
		} finally {
			one.release();
		}
	};

	const sessionName = (app: string, folder: string): string => {
		const base = basename(folder.replace(/\/+$/, "")) || folder;
		const name = base === "" || base === "/" ? app : `${app} — ${base}`;
		return name.length <= 200 ? name : name.slice(0, 200);
	};

	const makeOutletThing = async (
		things: Reference<typeof Things>,
		session: SessionId,
		app: string,
		person: PersonId,
		ctx: Scope,
	): Promise<ThingId> => {
		const { thing } = await makeThing(
			things,
			OutletKind,
			{ workspace: session, name: app, input: { app }, by: { kind: "person", person } },
			ctx,
		);
		return thing;
	};

	const doEnsureSession = async (
		person: PersonId,
		app: string,
		folder: string,
		device: string,
		ctx: Scope,
	): Promise<SessionRecord> => {
		const key = folderKey(device, folder);
		const store = await ctx.get(OutletStore, {});
		try {
			const existing = await store.find({ person, app, folder: key }, ctx);
			const things = await ctx.get(Things, {});
			try {
				if (existing !== null && (await sessionLive(existing.session, ctx))) {
					const kind = await things.kindOf({ thing: existing.thing as ThingId }, ctx);
					if (kind === OutletKind.name) return existing;
					const thing = await makeOutletThing(things, existing.session, app, person, ctx);
					const row: SessionRecord = { ...existing, thing };
					await store.save(row, ctx);
					return row;
				}
				const machine = await deviceOf(ctx);
				const pi = await things.pi({}, ctx);
				const defaults = await nearestDefaults(pi, ctx);
				const rows = await offeredModels(pi, "new");
				let model = defaults.model;
				if (model !== null && !choiceOffered(rows, model)) model = firstOffered(rows);
				if (model === null) model = firstOffered(rows);
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: pi,
						name: device === "" ? sessionName(app, folder) : `${sessionName(app, folder)} on ${device}`,
						input: {
							model,
							location: device === "" ? { kind: "folder", location: { machine, folder } } : null,
						},
						by: { kind: "person", person },
					},
					ctx,
				);
				const session = sessionOf(made.workspace);
				// The code is on the app's device. Its agent works nowhere here, or it would read and change another copy
				// of it; what the app shows it comes through the app's own tools.
				if (device !== "") {
					await withAgent(session, ctx, async (agent) => {
						const configure = withTicks(agent, "configure");
						if (configure === undefined) throw forbidden("outlet: you may not configure this session");
						const main = (await until(agent.main, (value) => value !== undefined, ctx)) ?? ROOT_MAIN;
						await configure.moveLocation({ conversation: main, location: null }, ctx);
					});
				}
				const thing = await makeOutletThing(things, session, app, person, ctx);
				const row: SessionRecord = { person, app, folder: key, machine, session, thing };
				await store.save(row, ctx);
				return row;
			} finally {
				things.release();
			}
		} finally {
			store.release();
		}
	};

	const ensureSession = (
		person: PersonId,
		app: string,
		folder: string,
		device: string,
		ctx: Scope,
	): Promise<SessionRecord> => {
		const key = `${person}\0${app}\0${folderKey(device, folder)}`;
		const running = ensuring.get(key);
		if (running !== undefined) return running;
		const made = doEnsureSession(person, app, folder, device, ctx).finally(() => ensuring.delete(key));
		ensuring.set(key, made);
		return made;
	};

	const sendReady = async (socket: WebSocketHandle, session: SessionId, ctx: Scope): Promise<void> => {
		const rows = await offeredModels(session, "own");
		const current = await withAgent(session, ctx, async (agent) =>
			until(agent.model, (value) => value !== undefined, ctx),
		);
		const model =
			current === null || current === undefined
				? null
				: { provider: current.provider, model: current.model, name: nameOfModel(rows, current) };
		const models = rows.flatMap((row) =>
			row.models.map((info) => ({ provider: row.provider, model: info.model, name: info.name })),
		);
		send(socket, { t: "ready", session, model, models });
	};

	const setSessionModel = async (
		session: SessionId,
		choice: { provider: string; model: string; thinking: ThinkingLevel },
		ctx: Scope,
	): Promise<void> => {
		await withAgent(session, ctx, async (agent) => {
			const configure = withTicks(agent, "configure");
			if (configure === undefined) throw forbidden("outlet: you may not configure this session's model");
			const main = (await until(agent.main, (value) => value !== undefined, ctx)) ?? ROOT_MAIN;
			await configure.setModel(
				{
					conversation: main,
					model: {
						provider: choice.provider as never,
						model: choice.model as never,
						thinking: choice.thinking,
					},
				},
				ctx,
			);
		});
	};

	/** Serializes changes to one session's model settings (the `model` frame and a complete's preload) per session. */
	const modelLocks = new Map<SessionId, Promise<void>>();
	const withModelLock = <T>(session: SessionId, run: () => Promise<T>): Promise<T> => {
		const before = modelLocks.get(session) ?? Promise.resolve();
		const next = before.catch(() => {}).then(run);
		const tail = next.then(
			() => undefined,
			() => undefined,
		);
		modelLocks.set(session, tail);
		void tail.then(() => {
			if (modelLocks.get(session) === tail) modelLocks.delete(session);
		});
		return next;
	};

	/**
	 * Makes the session's worker load `model`'s definition for a complete. If it is not the main conversation's current
	 * model, gives the main conversation its own choice and puts `model` as the session's default briefly; the worker's
	 * models-in-use keeps the definition for the worker's life, and the default is restored before returning. The main
	 * conversation's model is never changed.
	 */
	const preloadCompleteModel = async (
		session: SessionId,
		model: Proposal,
		thinking: ThinkingLevel | undefined,
		ctx: Scope,
	): Promise<void> => {
		await withModelLock(session, async () => {
			const state = await withAgent(session, ctx, async (agent) => {
				const main = (await until(agent.main, (value) => value !== undefined, ctx)) ?? ROOT_MAIN;
				const defaultModel = (await until(agent.model, (value) => value !== undefined, ctx)) ?? null;
				const settings = await until(agent.settings, () => true, ctx);
				const mainModel =
					settings.rows.find((row: { conversation: string; model?: unknown }) => row.conversation === main)
						?.model ?? defaultModel;
				return {
					main,
					defaultModel: defaultModel as ModelChoice | null,
					mainModel: mainModel as ModelChoice | null,
				};
			});
			if (
				state.mainModel !== null &&
				state.mainModel.provider === model.provider &&
				state.mainModel.model === model.model
			)
				return;
			const level: ThinkingLevel = thinking ?? state.mainModel?.thinking ?? state.defaultModel?.thinking ?? "off";
			if (state.mainModel !== null) {
				await withAgent(session, ctx, async (agent) => {
					const configure = withTicks(agent, "configure");
					if (configure === undefined) throw forbidden("outlet: you may not configure this session's model");
					await configure.setModel({ conversation: state.main, model: state.mainModel }, ctx);
				});
			}
			try {
				await withAgent(session, ctx, async (agent) => {
					const configure = withTicks(agent, "configure");
					if (configure === undefined) throw forbidden("outlet: you may not configure this session's model");
					await configure.setModel(
						{
							model: {
								provider: model.provider as never,
								model: model.model as never,
								thinking: level,
							},
						},
						ctx,
					);
				});
				await root(async (server) => {
					await (await sessionWorker(server, session)).model(
						{ provider: model.provider, model: model.model, thinking: level, anywhere: true },
						withAbortSignal(AbortSignal.timeout(10_000), server),
					);
				}, ctx);
			} finally {
				await withAgent(session, ctx, async (agent) => {
					const configure = withTicks(agent, "configure");
					if (configure === undefined) throw forbidden("outlet: you may not configure this session's model");
					await configure.setModel({ model: state.defaultModel }, ctx);
				});
			}
		});
	};

	const closeSocket = (socket: WebSocketHandle): void => {
		const state = socketStates.get(socket);
		socketStates.delete(socket);
		for (const [id, pending] of [...appCalls]) {
			if (pending.socket !== socket) continue;
			appCalls.delete(id);
			pending.resolve({ error: "The app disconnected." });
		}
		const app = state?.app;
		if (app === undefined) return;
		const out = sessions.get(app.session);
		if (out === undefined) return;
		out.sockets.delete(socket);
		const closing = [...out.calls.values()].filter((call) => call.socket === socket);
		for (const call of closing) {
			if (call.finished) continue;
			out.calls.delete(call.id);
			call.finished = true;
			if (call.kind === "complete") {
				void root(async (server) => {
					await (await sessionWorker(server, call.session)).stop({ id: call.id }, server);
				}).catch(() => {});
			} else {
				call.close();
			}
		}
		if (out.sockets.size === 0 && out.calls.size === 0) sessions.delete(app.session);
		void publishSessionApp(app.session).catch((error: unknown) => {
			if (isChordError(error) && (error.code === "released" || error.code === "not_ready" || error.code === "gone"))
				return;
			reportError("outlet: publishing a session's app", error, BACKGROUND_CONTEXT);
		});
	};

	const handleAsk = async (
		msg: Record<string, unknown>,
		socket: WebSocketHandle,
		app: SocketApp,
		ctx: Scope,
		principal: Extract<PiRoamPrincipal, { kind: "person" }>,
	): Promise<void> => {
		const id = frameId(msg);
		if (id === undefined) {
			failFrame(socket, msg, "ask needs a usable id.");
			return;
		}
		const rawText = typeof msg.text === "string" ? msg.text : undefined;
		if (rawText === undefined || rawText.trim() === "") {
			send(socket, { t: "failed", id, why: "ask needs non-empty text." });
			return;
		}
		const out = sessionOut(app.session);
		if (out.calls.has(id)) {
			send(socket, { t: "failed", id, why: "A call with this id is already running." });
			return;
		}
		const about = typeof msg.about === "string" && msg.about.trim() !== "" ? msg.about.trim() : undefined;
		const sentText = about === undefined ? rawText : `${rawText}\n\nAbout: ${about}`;
		let closeAsk = (): void => {};
		const call: AskCall = {
			id,
			kind: "ask",
			socket,
			session: app.session,
			finished: false,
			close: () => closeAsk(),
		};
		out.calls.set(id, call);
		let finished = false;
		let stopWatch = (): void => {};
		let releaseFeed: (() => void) | undefined;
		const finalize = (frame?: Record<string, unknown>): void => {
			if (finished) return;
			finished = true;
			call.finished = true;
			if (out.calls.get(id) === call) out.calls.delete(id);
			if (frame !== undefined) send(socket, frame);
			try {
				stopWatch();
			} catch {}
			try {
				releaseFeed?.();
			} catch {}
		};
		closeAsk = () => finalize();
		try {
			const main = await withAgent(
				app.session,
				ctx,
				async (agent) => (await until(agent.main, (value) => value !== undefined, ctx)) ?? ROOT_MAIN,
			);
			const feed = await ctx.get(AgentConversation, { session: app.session, conversation: main });
			releaseFeed = () => feed.release();
			const viewable = feed.view as unknown as { watch(context: Context): Promise<AskWatch> };
			const watch = await viewable.watch(ctx);
			stopWatch = () => void watch.stop();
			const initial = watch.value as ViewValue | null;
			const frontier = initial?.entries.reduce((max, entry) => Math.max(max, entry.id), 0) ?? 0;
			const initialCost = totalCost(initial);
			let inputEntryId: number | undefined;
			let sawRun = false;
			const texts = new Map<string, string>();
			const order: string[] = [];
			const toolsSeen = new Set<string>();
			const allText = (): string => order.map((key) => texts.get(key) ?? "").join("");
			const considerMessage = (key: string, text: string): void => {
				const previous = texts.get(key);
				if (previous === undefined) {
					order.push(key);
					texts.set(key, text);
					if (text !== "") send(socket, { t: "delta", id, kind: "text", text });
					return;
				}
				if (text === previous) return;
				if (text.startsWith(previous)) {
					const delta = text.slice(previous.length);
					texts.set(key, text);
					if (delta !== "") send(socket, { t: "delta", id, kind: "text", text: delta });
				} else {
					texts.set(key, text);
				}
			};
			const considerTools = (content: unknown, requireArguments: boolean): void => {
				if (!Array.isArray(content)) return;
				for (const part of content) {
					if (!isObject(part) || part.type !== "toolCall") continue;
					if (typeof part.name !== "string" || part.name === "") continue;
					const callId =
						typeof part.id === "string" && part.id !== "" ? part.id : `${part.name}:${toolsSeen.size}`;
					if (toolsSeen.has(callId)) continue;
					const args = part.arguments;
					if (requireArguments && (!isObject(args) || Object.keys(args).length === 0)) continue;
					toolsSeen.add(callId);
					send(socket, { t: "step", id, tool: part.name, detail: shortDetail(args) });
				}
			};
			const processView = (value: unknown): void => {
				if (finished) return;
				const view = value as ViewValue | null | undefined;
				if (view === null || view === undefined) return;
				const entries = view.entries;
				if (inputEntryId === undefined) {
					const mine = entries.find((entry) => isOurInput(entry, frontier, principal.person, sentText));
					if (mine !== undefined) inputEntryId = mine.id;
				}
				if (inputEntryId === undefined) return;
				const live = view.docs["pi.live"] as LiveView | undefined;
				for (const entry of entries) {
					if (entry.id <= inputEntryId) continue;
					const message = entry.model?.[0];
					if (!isObject(message) || message.role !== "assistant") continue;
					const timestamp = typeof message.timestamp === "number" ? message.timestamp : entry.id;
					const key = `t:${timestamp}`;
					considerMessage(key, messageText(message.content));
					considerTools(message.content, false);
				}
				const partial = live?.generation?.message;
				if (isObject(partial)) {
					const timestamp = typeof partial.timestamp === "number" ? partial.timestamp : 0;
					const key = `t:${timestamp}`;
					considerMessage(key, messageText(partial.content));
					considerTools(partial.content, true);
				}
				if (live?.run !== undefined) {
					sawRun = true;
					return;
				}
				const failure = live?.runFailure;
				if (failure !== undefined) {
					const why =
						failure.reason === "aborted" ? "stopped" : (failure.detail ?? failure.reason ?? "The run failed.");
					finalize({ t: "failed", id, why });
					return;
				}
				let answered = false;
				let finalText: string | undefined;
				for (const entry of entries) {
					if (entry.id <= inputEntryId) continue;
					const message = entry.model?.[0];
					if (!isObject(message) || message.role !== "assistant") continue;
					const stop = message.stopReason;
					if (stop === "toolUse" || stop === "error" || stop === "aborted" || stop === "pending") continue;
					answered = true;
					finalText = messageText(message.content);
				}
				if (answered) {
					const text = allText();
					const cost = Math.max(0, totalCost(view) - initialCost);
					finalize({
						t: "done",
						id,
						...(text === ""
							? finalText === undefined || finalText === ""
								? {}
								: { text: finalText }
							: { text }),
						...(Number.isFinite(cost) ? { cost } : {}),
					});
				} else if (sawRun) {
					// The run ended with no answer and no failure recorded yet: another input may be starting its run.
				}
			};
			watch.start(async (call) => {
				if (call.kind === "value") processView(call.value);
			});
			processView(watch.value);
			await root(async (root) => {
				await (await root.get(SessionControl, { session: app.session })).send(
					{
						text: sentText,
						author: { kind: "person", person: principal.person, name: principal.name },
						// An app counts its ids from the start again each time it runs: they name nothing beyond its socket.
						requestId: `outlet:${randomUUID()}`,
					},
					root,
				);
			}, ctx);
		} catch (error) {
			finalize({ t: "failed", id, why: errorMessage(error) });
		}
	};

	const handleComplete = async (
		msg: Record<string, unknown>,
		socket: WebSocketHandle,
		app: SocketApp,
		ctx: Scope,
	): Promise<void> => {
		const id = frameId(msg);
		const fail = (why: string): void => {
			send(socket, { t: "failed", id: id ?? failedId(msg), why });
		};
		if (id === undefined) {
			fail("complete needs a usable id.");
			return;
		}
		const content = typeof msg.content === "string" ? msg.content : undefined;
		const system = typeof msg.system === "string" ? msg.system : "";
		if (content === undefined || content.trim() === "") {
			fail("complete needs non-empty content.");
			return;
		}
		let tool: { name: string; description: string; parameters: JsonValue } | undefined;
		if (msg.tool !== undefined && msg.tool !== null) {
			if (
				!isObject(msg.tool) ||
				typeof msg.tool.name !== "string" ||
				msg.tool.name === "" ||
				typeof msg.tool.description !== "string" ||
				!isObject(msg.tool.parameters)
			) {
				fail("complete.tool needs name, description and an object parameters.");
				return;
			}
			tool = {
				name: msg.tool.name,
				description: msg.tool.description,
				parameters: msg.tool.parameters as JsonValue,
			};
		}
		let model: Proposal | undefined;
		if (msg.model !== undefined && msg.model !== null) {
			if (isObject(msg.model)) {
				if (
					typeof msg.model.provider !== "string" ||
					typeof msg.model.model !== "string" ||
					msg.model.provider === "" ||
					msg.model.model === ""
				) {
					fail("complete.model needs provider and model.");
					return;
				}
				model = { provider: msg.model.provider, model: msg.model.model };
			} else if (typeof msg.model === "string") {
				const slash = msg.model.indexOf("/");
				if (slash <= 0 || slash === msg.model.length - 1) {
					fail("complete.model must be { provider, model }.");
					return;
				}
				model = { provider: msg.model.slice(0, slash), model: msg.model.slice(slash + 1) };
			} else {
				fail("complete.model must be { provider, model }.");
				return;
			}
		}
		let thinking: ThinkingLevel | undefined;
		if (msg.thinking !== undefined && msg.thinking !== null) {
			if (!isThinkingLevel(msg.thinking)) {
				fail(`complete.thinking must be one of ${THINKING_LEVELS.join(", ")}.`);
				return;
			}
			thinking = msg.thinking;
		}
		const out = sessionOut(app.session);
		if (out.calls.has(id)) {
			fail("A call with this id is already running.");
			return;
		}
		const call: CompleteCall = { id, kind: "complete", socket, session: app.session, finished: false };
		out.calls.set(id, call);
		try {
			if (model !== undefined) await preloadCompleteModel(app.session, model, thinking, ctx);
			await root(async (server) => {
				await (await sessionWorker(server, app.session)).complete(
					{
						id,
						system,
						content,
						...(tool === undefined ? {} : { tool }),
						...(model === undefined ? {} : { model }),
						...(thinking === undefined ? {} : { thinking }),
					},
					server,
				);
			}, ctx);
			if (call.finished) {
				void root(async (server) => {
					await (await sessionWorker(server, app.session)).stop({ id }, server);
				}).catch(() => {});
			}
		} catch (error) {
			if (out.calls.get(id) === call) out.calls.delete(id);
			call.finished = true;
			send(socket, { t: "failed", id, why: errorMessage(error) });
		}
	};

	const serveSocket = async (socket: WebSocketHandle, _request: HttpRequest, ctxIn: Ctx): Promise<void> => {
		const ctx = ctxIn as unknown as Scope;
		const principal = ctx.principal;
		if (principal?.kind !== "person") {
			socket.close(1008, "a person signs in");
			return;
		}
		const state: SocketState = {};
		socketStates.set(socket, state);
		let closed = false;
		let stopSignInWatch: (() => void) | undefined;
		socket.once("close", () => {
			closed = true;
			try {
				stopSignInWatch?.();
			} catch {}
			closeSocket(socket);
		});
		if (principal.signIn !== undefined) {
			const signIn = principal.signIn;
			try {
				const watchRef = await ctx.get(SignInsOfPerson, { person: principal.person });
				const watchable = watchRef.ids as unknown as {
					watch(context: Context): Promise<AskWatch>;
				};
				const watch = await watchable.watch(ctx);
				const alive = (value: unknown): boolean =>
					isObject(value) && Array.isArray(value.rows) && value.rows.some((each) => each === signIn);
				if (!alive(watch.value)) {
					void watch.stop();
					socket.close(1008, "sign-in ended");
					return;
				}
				watch.start(async (call) => {
					if (call.kind === "value" && !alive(call.value)) socket.close(1008, "sign-in ended");
				});
				stopSignInWatch = () => void watch.stop();
			} catch (error) {
				reportError("outlet: watching a sign-in", error, ctx);
			}
		}
		const handleFrame = async (raw: unknown): Promise<void> => {
			if (closed) return;
			if (!isObject(raw) || typeof raw.t !== "string") {
				failFrame(socket, raw, "A frame must be a JSON object with a string t.");
				return;
			}
			if (state.app === undefined) {
				if (raw.t !== "hello") {
					failFrame(socket, raw, "Send hello before any other frame.");
					return;
				}
				if (
					typeof raw.app !== "string" ||
					raw.app.trim() === "" ||
					raw.app.length > 200 ||
					typeof raw.version !== "string" ||
					typeof raw.folder !== "string" ||
					raw.folder.trim() === "" ||
					!Array.isArray(raw.tools)
				) {
					failFrame(socket, raw, "hello needs a non-empty app, a version, a folder and a tools array.");
					return;
				}
				const tools: { name: string; description: string; parameters: JsonValue }[] = [];
				for (const tool of raw.tools) {
					if (
						!isObject(tool) ||
						typeof tool.name !== "string" ||
						tool.name === "" ||
						typeof tool.description !== "string" ||
						!isObject(tool.parameters)
					) {
						failFrame(socket, raw, "Each hello tool needs a name, a description and an object parameters.");
						return;
					}
					tools.push({
						name: tool.name,
						description: tool.description,
						parameters: tool.parameters as JsonValue,
					});
				}
				const appName = raw.app.trim();
				const folder = raw.folder.trim();
				let row: SessionRecord;
				try {
					row = await ensureSession(principal.person, appName, folder, deviceName(raw.device), ctx);
				} catch (error) {
					socket.close(1008, reasonOf(errorMessage(error)));
					return;
				}
				if (closed) return;
				const app: SocketApp = {
					app: appName,
					version: raw.version,
					folder,
					tools,
					session: row.session,
					person: principal.person,
					personName: principal.name,
				};
				state.app = app;
				sessionOut(app.session).sockets.set(socket, app);
				await publishSessionApp(app.session);
				try {
					await sendReady(socket, app.session, ctx);
				} catch (error) {
					socket.close(1011, reasonOf(errorMessage(error)));
				}
				return;
			}
			const app = state.app;
			switch (raw.t) {
				case "hello":
					failFrame(socket, raw, "hello has already been accepted.");
					return;
				case "complete":
					await handleComplete(raw, socket, app, ctx);
					return;
				case "ask":
					await handleAsk(raw, socket, app, ctx, principal);
					return;
				case "stop": {
					const id = frameId(raw);
					if (id === undefined) {
						failFrame(socket, raw, "stop needs a usable id.");
						return;
					}
					const out = sessions.get(app.session);
					const call = out?.calls.get(id);
					if (call === undefined || call.socket !== socket || call.finished) return;
					out!.calls.delete(id);
					call.finished = true;
					send(socket, { t: "failed", id, why: "stopped" });
					if (call.kind === "complete") {
						void root(async (server) => {
							await (await sessionWorker(server, app.session)).stop({ id }, server);
						}).catch(() => {});
					} else {
						call.close();
						void root(async (server) => {
							await (await server.get(SessionControl, { session: app.session })).stop({}, server);
						}).catch(() => {});
					}
					return;
				}
				case "result": {
					const callId = frameId({ id: raw.call });
					if (callId === undefined) {
						failFrame(socket, raw, "result needs a call id.");
						return;
					}
					const pending = appCalls.get(callId);
					if (pending === undefined || pending.socket !== socket) return;
					appCalls.delete(callId);
					const error = typeof raw.error === "string" && raw.error !== "" ? raw.error : undefined;
					if (error !== undefined) {
						pending.resolve({ error });
					} else if (Object.hasOwn(raw, "ok")) {
						pending.resolve({ ok: raw.ok as JsonValue });
					} else {
						pending.resolve({});
					}
					return;
				}
				case "model": {
					if (
						typeof raw.provider !== "string" ||
						raw.provider === "" ||
						typeof raw.model !== "string" ||
						raw.model === "" ||
						!isThinkingLevel(raw.thinking)
					) {
						failFrame(socket, raw, "model needs a provider, a model and a thinking level.");
						return;
					}
					try {
						const choice = { provider: raw.provider, model: raw.model, thinking: raw.thinking };
						await withModelLock(app.session, async () => {
							await setSessionModel(app.session, choice, ctx);
							await root(async (server) => {
								await (await sessionWorker(server, app.session)).model(
									choice,
									withAbortSignal(AbortSignal.timeout(10_000), server),
								);
							}, ctx);
						});
					} catch (error) {
						reportError("outlet: setting a session's model", error, ctx);
						failFrame(socket, raw, errorMessage(error));
					}
					return;
				}
				default:
					failFrame(socket, raw, `Unknown frame type ${JSON.stringify(raw.t)}.`);
					return;
			}
		};
		let queue: Promise<void> = Promise.resolve();
		socket.on("message", (data: unknown) => {
			queue = queue
				.then(async () => {
					if (closed) return;
					let parsed: unknown;
					try {
						parsed = JSON.parse(String(data));
					} catch {
						send(socket, { t: "failed", id: "", why: "The frame is not valid JSON." });
						return;
					}
					await handleFrame(parsed);
				})
				.catch((error: unknown) => {
					if (!closed) {
						reportError("outlet: a socket frame", error, ctx);
						socket.close(1011, "the outlet failed");
					}
				});
		});
		if (socket.readyState !== socket.OPEN) closeSocket(socket);
	};

	host.serve(OutletStore, (_params, self) => {
		const rows = self.table(SessionsTable);
		const apps = self.table(AppsTable);
		self.onLive(async (ctx) => {
			await self.tx(async (tx) => {
				for await (const row of tx.rows(apps, query(AppsTable))) tx.delete(apps, { session: row.session });
				return null;
			}, ctx);
		});
		return {
			find: ({ person, app, folder }: { person: PersonId; app: string; folder: string }, ctx: Scope) =>
				self.tx(async (tx) => (await tx.get(rows, { person, app, folder })) ?? null, ctx),
			save: (row: SessionRecord, ctx: Scope) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
			apps: self.queries(
				apps,
				{ map: ({ state }) => state },
				{
					one: ({ session }: { session: SessionId }) => query(AppsTable).where((row) => eq(row.session, session)),
				},
			),
			setApp: ({ session, state }: { session: SessionId; state: AppStateValue }, ctx: Scope) =>
				self.tx(async (tx) => {
					tx.put(apps, { session, state });
					return null;
				}, ctx),
		};
	});

	host.serve(PairingStore, (_params, self) => {
		const waiting = self.writable<PairWaiting[]>([]);
		return {
			waiting: self.derive([waiting], ([rows]) => rows),
			set: async ({ waiting: rows }: { waiting: PairWaiting[] }) => {
				waiting.set(rows);
				return null;
			},
		};
	});

	host.serve(SignInsOfPerson, ({ person }, self) => {
		const signIns = self.get(SignIns, {});
		const list = self.list("list", [[signIns.rows.ofPersonByLastUse, { person }]], { first: 100 });
		return {
			ids: self.derive([list.value], ([page]) => ({
				rows: page.rows.map((row) => String(row.signIn)),
				moreAfter: page.moreAfter,
			})) as never,
		};
	});

	thingServer(host, OutletKind, {
		implement: ({ workspace, self }) => {
			const session = sessionOf(workspace);
			const store = self.get(OutletStore, {});
			const row = self.liveQuery(store.apps.one, { session }, { first: 1 });
			const state = self.derive([row], ([{ rows }]) => rows[0] ?? DISCONNECTED);
			return {
				app: () => self.derive([state], ([value]) => value.app),
				connected: () => self.derive([state], ([value]) => value.connected),
				tools: () => self.derive([state], ([value]) => value.tools),
				call: ({ tool, args }: { tool: string; args: unknown }, ctx: Context) => callApp(session, tool, args, ctx),
			};
		},
	});

	host.serve(
		OutletEvents,
		({ session }, _principal, _admitted, _self) => {
			const completeOf = (id: string): CompleteCall | undefined => {
				const call = sessions.get(session)?.calls.get(id);
				return call?.kind === "complete" && !call.finished ? call : undefined;
			};
			return {
				delta: async ({ id, kind, text }: { id: string; kind: "text" | "thinking" | "args"; text: string }) => {
					const call = completeOf(id);
					if (call !== undefined) send(call.socket, { t: "delta", id, kind, text });
					return null;
				},
				done: async ({ id, text, args, cost }: { id: string; text?: string; args?: unknown; cost?: number }) => {
					const call = completeOf(id);
					if (call === undefined) return null;
					call.finished = true;
					sessions.get(session)?.calls.delete(id);
					send(call.socket, {
						t: "done",
						id,
						...(text === undefined ? {} : { text }),
						...(args === undefined ? {} : { args }),
						...(cost === undefined ? {} : { cost }),
					});
					return null;
				},
				failed: async ({ id, why }: { id: string; why: string }) => {
					const call = completeOf(id);
					if (call === undefined) return null;
					call.finished = true;
					sessions.get(session)?.calls.delete(id);
					send(call.socket, { t: "failed", id, why });
					return null;
				},
			};
		},
		{ admit: admitWorker },
	);

	host.serve(
		Pairing,
		(_params, _principal, _admitted, self) => {
			const store = self.get(PairingStore, {});
			return {
				waiting: store.waiting,
				allow: async ({ pair: id }: { pair: string }, ctx: Scope) => {
					const principal = ctx.principal;
					if (principal?.kind !== "person") throw forbidden("outlet: only a person allows an app");
					const pair = pairs.get(id);
					if (pair === undefined || pair.state !== "waiting" || pair.expiresAt <= Date.now()) {
						if (pair !== undefined) {
							dropPair(id);
							await publishWaiting();
						}
						throw invalid("args", "outlet: that pair is gone");
					}
					const signIns = await ctx.get(SignIns, {});
					try {
						const previous = await signIns.rows.ofIdentity.page(
							{ provider: "outlet", subject: subjectOf(pair) },
							100,
							ctx,
						);
						const issued = await signIns.issue(
							{
								person: principal.person,
								name: principal.name,
								provider: "outlet",
								subject: subjectOf(pair),
								label: pair.device === "" ? `${pair.app} on this Mac` : subjectOf(pair),
								kind: "device",
							},
							ctx,
						);
						for (const row of previous.items) {
							const person = row.principal.kind === "person" ? row.principal.person : undefined;
							if (person !== undefined) {
								await signIns.revoke({ person, signIn: row.signIn }, ctx);
							}
						}
						await settlePair(pair, "allowed", issued.token);
					} finally {
						signIns.release();
					}
					return null;
				},
				refuse: async ({ pair: id }: { pair: string }, _ctx: Scope) => {
					const pair = pairs.get(id);
					if (pair === undefined || pair.state !== "waiting" || pair.expiresAt <= Date.now()) {
						if (pair !== undefined) dropPair(id);
						await publishWaiting();
						throw invalid("args", "outlet: that pair is gone");
					}
					await settlePair(pair, "refused");
					return null;
				},
			};
		},
		{ admit: admitOwner },
	);

	const postPair = async (request: HttpRequest): Promise<HttpResponse> => {
		const from = pairFrom(request);
		if (from === undefined) return { kind: "error" as const, status: 403 };
		const body = await request.json();
		const app = isObject(body) && typeof body.app === "string" ? body.app.trim() : "";
		if (app === "" || app.length > 200) {
			return { kind: "error" as const, status: 400, message: "app is required" };
		}
		const device = isObject(body) ? deviceName(body.device) : "";
		if (from.kind === "tailnet" && device === "") {
			return { kind: "error" as const, status: 400, message: "device is required from another machine" };
		}
		const login = from.kind === "tailnet" ? from.login : "";
		const old = waitingByApp.get(subjectOf({ app, device }));
		if (old !== undefined) dropPair(old);
		const id = uuidv7();
		const code = String(randomInt(0, 10_000)).padStart(4, "0");
		const pair: Pair = {
			pair: id,
			app,
			device,
			login,
			code,
			expiresAt: Date.now() + PAIR_MS,
			state: "waiting",
		};
		pair.timer = setTimeout(() => {
			void expirePair(id);
		}, PAIR_MS);
		pair.timer.unref?.();
		pairs.set(id, pair);
		waitingByApp.set(subjectOf(pair), id);
		await publishWaiting();
		return { kind: "json" as const, value: { pair: id, code } as unknown as JsonValue };
	};

	const getPair = async (request: HttpRequest): Promise<HttpResponse> => {
		if (pairFrom(request) === undefined) return { kind: "error" as const, status: 403 };
		const id = request.params.id ?? "";
		const pair = pairs.get(id);
		if (pair === undefined) return { kind: "json" as const, value: { state: "gone" } as unknown as JsonValue };
		if (pair.state === "waiting") {
			if (pair.expiresAt <= Date.now()) {
				dropPair(id);
				await publishWaiting();
				return { kind: "json" as const, value: { state: "gone" } as unknown as JsonValue };
			}
			return { kind: "json" as const, value: { state: "waiting" } as unknown as JsonValue };
		}
		if (pair.state === "refused") {
			dropPair(id);
			return { kind: "json" as const, value: { state: "refused" } as unknown as JsonValue };
		}
		const token = pair.token ?? "";
		dropPair(id);
		return { kind: "json" as const, value: { state: "allowed", token } as unknown as JsonValue };
	};

	contribute(host, outletPlugin.id("http"), (self) => {
		const runtime = self.registry(ServerRuntime);
		rootHost = runtime.value.host;
		self.contribute(Http, {
			routes: {
				[`POST ${PAIR_PATH}`]: { public: true, handler: postPair },
				[`GET ${PAIR_PATH}/:id`]: { public: true, handler: getPair },
			},
			sockets: {
				[SOCKET_PATH]: (socket, request, ctx) => serveSocket(socket, request, ctx),
			},
		});
	});
});
