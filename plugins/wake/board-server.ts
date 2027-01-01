// The board on the server: the page's list, live, and the automations of other sessions for an agent that manages them,
// done as the server.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	type FacetHost,
	idOf,
	invalid,
	type PiRoamPrincipal,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { type Act, type BoardId, BoardKind, type BoardRow, type Elsewhere } from "./board.ts";
import { type AutomationId, AutomationKind, bodyOf } from "./contract.ts";
import { isFailing } from "./rules.ts";
import { Automations, type Row } from "./store.ts";

type Scope = Ctx<PiRoamPrincipal>;

/** The most automations the page shows. */
const BOARD_MAX = 1_000;
/** How much of an action the list searches in. */
const SEARCHED = 400;
/** How much of what its newest run said an agent's list shows. */
const SAID = 300;

const inShort = (
	{ thing, workspace, routine }: Row,
	{ name, archived }: { readonly name: string; readonly archived: boolean },
): BoardRow => {
	const { action, trigger, paused, next, running, history, waiting, waits, expires } = routine;
	const last = history[0];
	return {
		...{ thing, workspace, name, archived, trigger, paused, next, waiting, expires },
		waits: waits?.for ?? null,
		does: action.kind,
		text: bodyOf(action).slice(0, SEARCHED),
		running: running?.at ?? null,
		last: last === undefined ? null : { at: last.ended ?? last.at, failed: isFailing(routine) },
	};
};

/** Serves the board; answers how to have the page read the automations' names again. */
export function serveBoard(host: FacetHost<PiRoamPrincipal>): () => void {
	/** One for each page's hold of the list. */
	const rereads = new Set<() => void>();
	thingServer(host, BoardKind, {
		implement: ({ self, thing: board, granted }) => {
			const runtime = self.registry(ServerRuntime);
			/** As the server: who calls has no role where the automation is. */
			const asServer = <T>(work: (root: Scope) => Promise<T>, ctx: Scope) =>
				runtime.value.host.root((root) => work(root as Scope), ctx);
			const list = () => {
				const things = self.get(Things, {});
				const stored = self.liveQuery(self.get(Automations, {}).rows.every, {}, { first: BOARD_MAX });
				/**
				 * What the things layer knows of each: read again as the rows change, and now and then for what the sidebar
				 * did (a rename, an archived session).
				 */
				const about = self.writable<Readonly<Record<string, { name: string; archived: boolean }>>>({});
				const read = async (rows: readonly Row[], ctx: Scope) => {
					const away = await archivedIn(rows, things, ctx);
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
				const reread = () =>
					void asServer((root) => read(stored.value?.rows ?? [], root), BACKGROUND_CONTEXT as Scope).catch(
						() => {},
					);
				self.open(
					async () => {
						rereads.add(reread);
						return setInterval(reread, 10_000);
					},
					(timer) => {
						rereads.delete(reread);
						clearInterval(timer);
					},
				);
				return self.derive([stored, about], ([{ rows }, known]) =>
					rows.flatMap((row) => (known[row.thing] === undefined ? [] : [inShort(row, known[row.thing]!)])),
				);
			};
			// An agent holds the board for its methods: it gets no list of its own.
			const rows = granted.has("rows") ? list() : undefined;
			return {
				rows: () => rows!,
				every: (_args, ctx) =>
					asServer(async (root) => {
						const all = await (await root.get(Automations, {})).all({}, root);
						const told = await elsewhere(all, board, root);
						return told.map((one) => ({
							...one,
							automation: {
								...one.automation,
								state: null,
								history: one.automation.history
									.slice(0, 1)
									.map((run) => ({ ...run, said: run.said.slice(-SAID) })),
							},
						}));
					}, ctx),
				one: ({ thing }, ctx) => asServer((root) => oneOf(thing, board, root), ctx),
				address: ({ thing, renew }, ctx) =>
					asServer(async (root) => {
						const found = await oneOf(thing, board, root);
						if (found === null) throw invalid("args", `there is no automation ${thing}`);
						return (await editing(found, root)).address({ ...(renew === undefined ? {} : { renew }) }, root);
					}, ctx),
				act: ({ thing, act }, ctx) =>
					asServer(async (root) => {
						const found = await oneOf(thing, board, root);
						if (found === null) throw invalid("args", `there is no automation ${thing}`);
						if (found.archived) throw invalid("args", `the session of ${thing} is archived: restore it first`);
						await done(await editing(found, root), found.thing, act, root);
						for (const reread of rereads) reread();
						return null;
					}, ctx),
			};
		},
		making: async () => {},
	});
	return () => {
		for (const reread of rereads) reread();
	};
}

/** Those of `rows`' sessions that are archived. */
async function archivedIn(rows: readonly Row[], things: Pick<ThingsOf, "archivedOf">, ctx: Scope) {
	const workspaces = [...new Set(rows.map(({ workspace }) => workspace))];
	const found = await things.archivedOf({ workspaces }, ctx);
	return new Set(found.flatMap((one) => (one.archived ? [one.workspace] : [])));
}
type ThingsOf = Awaited<ReturnType<typeof thingsOf>>;
const thingsOf = (root: Scope) => root.get(Things, {});

/** `rows` with their names and sessions, but those of sessions where the board is hidden. */
async function elsewhere(rows: readonly Row[], board: BoardId, root: Scope): Promise<Elsewhere[]> {
	const things = await thingsOf(root);
	const away = await archivedIn(rows, things, root);
	const sessions = new Map<WorkspaceId, string | undefined>();
	for (const workspace of new Set(rows.map((row) => row.workspace)))
		sessions.set(workspace, away.has(workspace) ? "" : await openTo(workspace, board, root));
	const told: Elsewhere[] = [];
	for (const { thing, workspace, routine } of rows) {
		const sessionName = sessions.get(workspace);
		if (sessionName === undefined) continue;
		const name = (await things.nameOf({ thing }, root)) ?? "";
		told.push({
			...{ thing, name, session: workspace, sessionName, archived: away.has(workspace) },
			automation: routine,
		});
	}
	return told;
}
async function oneOf(thing: AutomationId, board: BoardId, root: Scope): Promise<Elsewhere | null> {
	const row = await (await root.get(Automations, {})).read({ thing }, root);
	return row === null ? null : ((await elsewhere([row], board, root))[0] ?? null);
}

/** The name of session `workspace`; `undefined` where the board is hidden. */
async function openTo(workspace: WorkspaceId, board: BoardId, root: Scope): Promise<string | undefined> {
	const things = await root.get(ThingsList, { workspace, kind: BoardKind.name, from: "" });
	const { rows } = await until(things.list, () => true, root);
	if (!rows.some((row) => !row.hidden && idOf(BoardKind, row) === board)) return undefined;
	const { info } = await root.get(Workspace, { workspace });
	return (await until(info, () => true, root)).name;
}

const editing = async ({ thing, session }: Elsewhere, root: Scope) =>
	withTicks(await root.get(AutomationKind.contract, { workspace: session, thing }), "edit")!;
type Editing = Awaited<ReturnType<typeof editing>>;
/** Does `act` to an automation through its own methods; what may be refused comes first. */
async function done(ref: Editing, thing: AutomationId, act: Act, root: Scope): Promise<void> {
	const things = await thingsOf(root);
	if (act.change !== undefined) await ref.change(act.change, root);
	if (act.name !== undefined) await things.rename({ thing, name: act.name }, root);
	if (act.paused !== undefined) await ref.setPaused({ paused: act.paused }, root);
	if (act.run === true) await ref.runNow({}, root);
	if (act.stop === true) await ref.stop({}, root);
	if (act.remove === true) await things.remove({ thing }, root);
}
