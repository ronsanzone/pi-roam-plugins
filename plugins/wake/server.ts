// The automation kind on the server: made in a session, kept in the store, run by the clock.
import { Script } from "node:vm";
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	defineFacet,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	sessionOf,
	until,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	makeThing,
	makeWorkspace,
	ServerRuntime,
	Things,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BoardKind, type BoardRow, Desk, SHARED_SESSION } from "./board.ts";
import { serveClock } from "./clock.ts";
import {
	AUTOMATIONS_MAX,
	type Automation,
	type AutomationId,
	AutomationKind,
	bodyOf,
	type ChangeGiven,
} from "./contract.ts";
import { actionOf, triggerOf, wallOf } from "./given.ts";
import { messages } from "./messages.ts";
import { Runner } from "./own.ts";
import { isFailing, jobOf, made, tooOften } from "./rules.ts";
import { Automations, type Row, serveStore } from "./store.ts";
import { nextAfter, problemOf, serverZone, type Trigger, zoneOf } from "./trigger.ts";

type Scope = Ctx<PiRoamPrincipal>;
/** Refused, in the same words for people and agents. */
const refuse = (problem: string) =>
	invalid("args", problem, {
		message: messages.message("problem", `${problem[0]!.toUpperCase()}${problem.slice(1)}.`),
	});
const must = <T>(read: T | string): T => {
	if (typeof read === "string") throw refuse(read);
	return read;
};

type Definition = Pick<Automation, "action" | "trigger" | "expires" | "timeout">;

/** Why code can't be read as code; `undefined`: it can. Reads only, runs nothing. */
function syntaxOf(code: string): string | undefined {
	try {
		new Script(`(async () => {\n${code}\n})`, { filename: "code", lineOffset: -1 });
		return undefined;
	} catch (error) {
		const line = /^code:(\d+)/.exec((error as Error).stack ?? "")?.[1];
		return `the code can't be read: ${(error as Error).message}${line === undefined ? "" : ` (line ${line})`}`;
	}
}

/** What `given` makes of `old`, or refused with what is wrong with it. */
function defined(given: ChangeGiven, old: Definition | undefined, now: number): Definition {
	const action = given.action === undefined ? old!.action : must(actionOf(given.action));
	const trigger = given.trigger === undefined ? old!.trigger : must<Trigger>(triggerOf(given.trigger, now));
	const wrong =
		(given.trigger === undefined ? undefined : problemOf(trigger, now)) ??
		tooOften(action, trigger) ??
		(given.action?.kind === "code" ? syntaxOf(given.action.code!) : undefined);
	if (wrong !== undefined) throw refuse(wrong);
	let expires = given.expires === null ? null : (old?.expires ?? null);
	if (typeof given.expires === "number") {
		if (given.expires <= now) throw refuse("the end is in the past");
		expires = given.expires;
	} else if (given.expires != null) {
		const at = wallOf(given.expires);
		if (at === undefined) throw refuse(`${given.expires} is no time: give one such as 2027-01-31T17:00`);
		const end: Trigger = { kind: "once", at, zone: serverZone() };
		const past = problemOf(end, now);
		if (past !== undefined) throw refuse(`the end: ${past}`);
		expires = nextAfter(end, now)!;
	}
	if (expires !== null && (given.expires != null || given.trigger !== undefined) && nextAfter(trigger, now)! > expires)
		throw refuse("it would end before it first runs");
	const own = action.kind === "prompt" && action.to.kind === "session";
	const asked = given.timeout === undefined ? (old?.timeout ?? null) : given.timeout;
	if (own && given.timeout != null)
		throw refuse("a prompt to this session has no time limit: its own work isn't cut off");
	if (asked !== null && (!Number.isInteger(asked) || asked < 1 || asked > 6 * 3600))
		throw refuse("a time limit is whole seconds, from 1 to 21600 (6 hours)");
	return { action, trigger, expires, timeout: own ? null : asked };
}

/** The most automations the page shows. */
const BOARD_MAX = 1_000;
/** How much of an action the list searches in. */
const SEARCHED = 400;

const inShort = (
	{ thing, workspace, routine }: Row,
	{ name, archived }: { readonly name: string; readonly archived: boolean },
): BoardRow => {
	const { action, trigger, paused, next, running, history } = routine;
	const last = history[0];
	return {
		...{ thing, workspace, name, archived, trigger, paused, next },
		does: action.kind,
		text: bodyOf(action).slice(0, SEARCHED),
		running: running?.at ?? null,
		last: last === undefined ? null : { at: last.ended ?? last.at, failed: isFailing(routine) },
	};
};

export default defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	serveStore(host);
	serveClock(host);
	/** Reads the automations' names again. */
	let reread = () => {};

	thingServer(host, BoardKind, {
		implement: ({ self }) => {
			const things = self.get(Things, {});
			const stored = self.liveQuery(self.get(Automations, {}).rows.every, {}, { first: BOARD_MAX });
			/** What the things layer knows of each: read again as the rows change, and now and then for what
			 * the sidebar did (a rename, an archived session). */
			const about = self.writable<Readonly<Record<string, { name: string; archived: boolean }>>>({});
			const read = async (rows: readonly Row[], ctx: Scope) => {
				const workspaces = [...new Set(rows.map(({ workspace }) => workspace))];
				const away = new Set(
					(await things.archivedOf({ workspaces }, ctx)).flatMap((one) => (one.archived ? [one.workspace] : [])),
				);
				const found = await Promise.all(
					rows.map(async ({ thing, workspace }) => {
						const name = (await things.nameOf({ thing }, ctx)) ?? "";
						return [thing, { name, archived: away.has(workspace) }] as const;
					}),
				);
				const next = Object.fromEntries(found);
				if (JSON.stringify(next) !== JSON.stringify(about.value)) about.set(next);
			};
			self.on(stored, ({ value: { rows } }, ctx) => read(rows, ctx as Scope));
			const runtime = self.registry(ServerRuntime);
			self.open(
				async () => {
					reread = () => {
						const rows = stored.value?.rows ?? [];
						void runtime.value.host.root((root) => read(rows, root as Scope), BACKGROUND_CONTEXT).catch(() => {});
					};
					return setInterval(reread, 10_000);
				},
				(timer) => clearInterval(timer),
			);
			return {
				rows: () =>
					self.derive([stored, about], ([{ rows }, known]) =>
						rows.flatMap((row) => (known[row.thing] === undefined ? [] : [inShort(row, known[row.thing]!)])),
					),
			};
		},
		making: async () => {},
	});

	host.serve(
		Desk,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const person = (ctx: Scope) => {
				if (ctx.principal?.kind !== "person") throw forbidden("wake: the desk is the owner's");
				return ctx.principal;
			};
			/** The session the desk's automations share, made by `by` when there is none, or it is archived or gone. */
			const share = async (by: string, root: Scope) => {
				const store = await root.get(Automations, {});
				const things = await root.get(Things, {});
				const kept = await store.shared({}, root);
				if (kept !== null && (await things.factsOf({ rows: [kept] }, root)).length > 0) return kept;
				const made = { workspace: await things.pi({}, root), name: SHARED_SESSION, input: {} };
				const { workspace } = await makeWorkspace(
					things,
					SessionWorkspace,
					{ ...made, by: { kind: "person", person: by as never } },
					root,
				);
				await store.share({ workspace }, root);
				return workspace;
			};
			// One after another, so that two at once don't make two.
			let turn: Promise<unknown> = Promise.resolve();
			const shared = (by: string, root: Scope) => {
				const mine = turn.then(() => share(by, root));
				turn = mine.catch(() => {});
				return mine;
			};
			return {
				preview: async ({ trigger: given, does }) => {
					const now = Date.now();
					const trigger = triggerOf(given, now);
					const problem =
						typeof trigger === "string"
							? trigger
							: (problemOf(trigger, now) ??
								(does === "prompt"
									? tooOften({ kind: "prompt", prompt: "", to: { kind: "session" } }, trigger)
									: undefined));
					if (typeof trigger === "string" || problem !== undefined)
						return { next: [], zone: "", problem: problem ?? "" };
					const next: number[] = [];
					for (let at = nextAfter(trigger, now); at !== null && next.length < 3; at = nextAfter(trigger, at))
						next.push(at);
					return { next, zone: zoneOf(trigger), problem: "" };
				},
				make: async ({ name, given, in: where }, ctx) => {
					const { person: by } = person(ctx);
					// Checked before a session is made for it.
					defined(given, undefined, Date.now());
					return runtime.value.host.root(async (root) => {
						const workspace = where ?? (await shared(by, root as Scope));
						const asked = { workspace, name, input: given, by: { kind: "person", person: by } } as const;
						const { thing } = await makeThing(await root.get(Things, {}), AutomationKind, asked, root);
						return { thing: thing as AutomationId };
					}, ctx);
				},
				ask: async ({ text }, ctx) => {
					const { person: by, name } = person(ctx);
					return runtime.value.host.root(async (root) => {
						const workspace = await shared(by, root as Scope);
						const control = await root.get(SessionControl, { session: sessionOf(workspace) });
						await control.send(
							{
								text: `Set up an automation: ${text}\n\nUse the automation tools (ronsanzone__wake__routine). Try shell and code once with run. Then say in one or two lines what you saved and when it runs next.`,
								author: { kind: "person", person: by, name },
								requestId: uuidv7(),
								whenBusy: "followUp",
							},
							root,
						);
						return { workspace };
					}, ctx);
				},
			};
		},
		{ admit: admitOwner },
	);

	thingServer(host, AutomationKind, {
		implement: ({ thing, self }) => {
			const store = self.get(Automations, {});
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			return {
				automation: () => self.derive([row], ([{ rows }]) => rows[0]?.routine ?? null),
				change: async (given, ctx) => {
					const old = (await store.read({ thing }, ctx))?.routine;
					if (old === undefined) return null;
					const now = Date.now();
					const to = { ...defined(given, old, now), ...(given.state === undefined ? {} : { state: given.state }) };
					const rescheduled = given.trigger !== undefined || given.expires !== undefined;
					if (Object.keys(given).length > 0) await store.change({ thing, to, rescheduled, now }, ctx);
					// A new name is given just before a change of nothing.
					reread();
					return null;
				},
				setPaused: ({ paused }, ctx) => store.setPaused({ thing, paused, now: Date.now() }, ctx),
				// The store's change wakes the clock, which starts it.
				runNow: async (_args, ctx) => {
					if ((await store.byHand({ thing, id: uuidv7(), now: Date.now() }, ctx)) === null)
						throw refuse("its last run is still under way");
					return null;
				},
				stop: async (_args, ctx) => {
					const run = (await store.read({ thing }, ctx))?.routine.running;
					if (run == null) return null;
					// Outlasts this call: a worker that is still waking is told too, and then doesn't start the job.
					const tell = (workspace: WorkspaceId, id: string) =>
						void runtime.value.host
							.root(async (root) => {
								const runner = await root.get(Runner, { session: sessionOf(workspace) });
								await runner.stop({ id }, root);
							}, BACKGROUND_CONTEXT)
							.catch(() => {});
					let told: string | undefined;
					// What it had said comes with the end the clock hears; the end below is for one nobody hears any more.
					for (let waited = 0; waited < STOPPING; waited += 100) {
						const found = await store.read({ thing }, ctx);
						const running = found?.routine.running;
						if (found == null || running?.id !== run.id) return null;
						// Its code may hand a prompt on meanwhile: another job.
						const { id } = jobOf(found.routine, running);
						if (id !== told) tell(found.workspace, id);
						told = id;
						await later(100);
					}
					const said = "Stopped by hand.";
					await store.end({ thing, id: run.id, state: "stopped", said, now: Date.now() }, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, workspace, input }, ctx) => {
			const place = await ctx.get(WorkspaceKindOf, { workspace });
			if ((await until(place.kind, (kind) => kind !== undefined, ctx)) !== SessionWorkspace.name)
				throw refuse("an automation belongs in a session");
			const store = await ctx.get(Automations, {});
			if ((await store.all({}, ctx)).filter((row) => row.workspace === workspace).length >= AUTOMATIONS_MAX)
				throw refuse(`this session has ${AUTOMATIONS_MAX} automations, the limit`);
			const now = Date.now();
			const routine = made({ ...defined(input, undefined, now), state: input.state ?? null }, now);
			await store.put({ thing, workspace, routine }, ctx);
		},
		deleted: async (thing, ctx) => {
			const store = await ctx.get(Automations, {});
			const row = await store.read({ thing }, ctx);
			await store.clear({ thing }, ctx);
			if (row === null) return;
			const { running } = row.routine;
			// A session deleted with it has no worker to tell; one asleep is woken only to stop something.
			if (running === null) return;
			await ctx
				.get(Runner, { session: sessionOf(row.workspace) })
				.then(async (runner) => {
					const { id } = jobOf(row.routine, running);
					// One not started yet is remembered as stopped until the clock has heard that.
					if (await runner.stop({ id }, ctx)) await runner.forget({ id }, ctx);
					await runner.gone({ automation: thing }, ctx);
				})
				.catch(() => {});
		},
	});
});
/** How long the end of a stopped run is waited for before it is written down without it. */
const STOPPING = 6_000;
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
