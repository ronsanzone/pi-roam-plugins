// The coordinator's own session: made with the rules when its thing is made, and made anew when it was deleted.
// An archived one is the person's to restore: nothing takes its place.
import {
	type Ctx,
	checkValue,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { COORDINATOR_RULES, RULES_NAME } from "./brief.ts";
import type { CoordinatorId, Plan } from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";
import { Coordinators } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

/** Who the plugin's sessions and things are made by. */
export const BY = { kind: "plugin", plugin: projectsPlugin.name, name: "Coordinator" } as const;

const NAME = "Coordinator";

/**
 * A coordinator session in project `workspace`, on `model` (the project's when it is none, or no model any more).
 * `orProjects`: where the make is refused with that model (it is no longer offered there), on the project's instead.
 */
export async function makeSession(
	workspace: WorkspaceId,
	model: unknown,
	ctx: Root,
	orProjects = false,
): Promise<SessionId> {
	const things = await ctx.get(Things, {});
	const known = model !== null && model !== undefined && checkValue(ModelChoice, model) === undefined;
	const make = async (input: { model?: ModelChoice }) =>
		sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace, name: NAME, input, by: BY }, ctx)).workspace,
		);
	if (!known) return make({});
	try {
		return await make({ model: model as ModelChoice });
	} catch (error) {
		if (!orProjects) throw error;
		// Whatever else refuses the make refuses this one too, and is what the caller hears.
		return make({});
	}
}

/** Gives `session` the rules as its instructions; `once`: unless it has them, in whatever words by now. */
export async function giveRules(session: SessionId, ctx: Root, once = false): Promise<void> {
	const workspace = session as string as WorkspaceId;
	if (once) {
		const listed = await (await ctx.get(ThingsList, { workspace, kind: InstructionsKind.name, from: "" })).list.watch(
			ctx,
		);
		const has = listed.value.rows.some((row) => row.name === RULES_NAME);
		await listed.stop();
		if (has) return;
	}
	const input = { text: COORDINATOR_RULES };
	await makeThing(await ctx.get(Things, {}), InstructionsKind, { workspace, name: RULES_NAME, input, by: BY }, ctx);
}

/**
 * Gives the coordinator `thing` of project `workspace` a new session after the one `board` names was deleted: the
 * tools are that session's from then on, and what waited for the old one reaches it. The board is marked before the
 * make, with the time, so a server that stopped between the make and its record finds that session again instead of
 * making a second. It is made on the model the first was made with, or the project's where that is offered no more.
 * Called by the watcher alone, whose looks come one after another.
 */
export async function takeOver(thing: CoordinatorId, workspace: WorkspaceId, board: Plan, root: Root): Promise<void> {
	const [project] = await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root);
	// Going with its project: there is nothing to make another in.
	if (project === undefined || project.archived) return;
	const store = await root.get(Coordinators, {});
	const left = board.takeover === "making" ? await unrecorded(workspace, board.markedAt, root) : undefined;
	await store.remaking({ thing, now: Date.now() }, root);
	const session = left ?? (await makeSession(workspace, board.model, root, true));
	await giveRules(session, root, left !== undefined);
	await store.takenOver({ thing, session, now: Date.now() }, root);
}

/** When a session's id (a UUIDv7, as Pi Roam mints them) was made, in ms; `NaN` for an id of another form. */
const madeAt = (id: string) => Number.parseInt(id.replaceAll("-", "").slice(0, 12), 16);

/**
 * The session the take-over marked at `markedAt` made in `workspace` and did not get to write down, if there is one:
 * of the coordinator's name, made since the mark, and named by no coordinator's row as its session or a worker's. An
 * older session of that name (kept from a coordinator since removed, or a person's own) is nobody's to take.
 */
async function unrecorded(workspace: WorkspaceId, markedAt: number, root: Root): Promise<SessionId | undefined> {
	const children = await (await root.get(Workspace, { workspace })).children.watch(root);
	const { rows } = children.value;
	await children.stop();
	const named = new Set<string>(
		(await (await root.get(Coordinators, {})).all({}, root)).flatMap(({ board }) => [
			...(board.coordinator === null ? [] : [board.coordinator]),
			...board.workers.map(({ session }) => session),
		]),
	);
	return rows
		.filter(
			(row) =>
				row.kind === SessionWorkspace.name &&
				row.name === NAME &&
				!named.has(row.workspace) &&
				madeAt(row.workspace) >= markedAt,
		)
		.map((row) => sessionOf(row.workspace))
		.sort()
		.at(-1);
}
