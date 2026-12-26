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

/** A coordinator session in project `workspace`, on `model` (the project's when it is none, or no model any more). */
export async function makeSession(workspace: WorkspaceId, model: unknown, ctx: Root): Promise<SessionId> {
	const things = await ctx.get(Things, {});
	const known = model !== null && model !== undefined && checkValue(ModelChoice, model) === undefined;
	const input = known ? { model: model as ModelChoice } : {};
	return sessionOf(
		(await makeWorkspace(things, SessionWorkspace, { workspace, name: NAME, input, by: BY }, ctx)).workspace,
	);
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
 * make, so a server that stopped between the make and its record finds that session again instead of making a second.
 * Called by the watcher alone, whose looks come one after another.
 */
export async function takeOver(thing: CoordinatorId, workspace: WorkspaceId, board: Plan, root: Root): Promise<void> {
	const [project] = await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root);
	// Going with its project: there is nothing to make another in.
	if (project === undefined || project.archived) return;
	const store = await root.get(Coordinators, {});
	const left = board.takeover === "making" ? await unrecorded(workspace, board, root) : undefined;
	await store.remaking({ thing }, root);
	const session = left ?? (await makeSession(workspace, board.model, root));
	await giveRules(session, root, left !== undefined);
	await store.takenOver({ thing, session, now: Date.now() }, root);
}

/** The session an earlier take-over made in `workspace` and did not get to write down, if there is one: the newest. */
async function unrecorded(workspace: WorkspaceId, board: Plan, root: Root): Promise<SessionId | undefined> {
	const children = await (await root.get(Workspace, { workspace })).children.watch(root);
	const { rows } = children.value;
	await children.stop();
	const known = new Set<string>(board.workers.map(({ session }) => session));
	return rows
		.filter((row) => row.kind === SessionWorkspace.name && row.name === NAME && !known.has(row.workspace))
		.map((row) => sessionOf(row.workspace))
		.sort()
		.at(-1);
}
