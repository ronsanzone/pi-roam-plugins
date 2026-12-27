// What the pane close tests do on the case's server, in the test's process.
import {
	BACKGROUND_CONTEXT as context,
	type PluginName,
	type SessionId,
	sessionOf,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, caseServer, ids, owner, testModelProvider } from "@earendil-works/pi-roam/v1/testing";

const PLUGIN = "pi.testing" as PluginName;

/** A session in `workspace` whose agent answers a message by calling its tool `tool`, once. */
export async function sessionCalling(workspace: WorkspaceId, tool: string): Promise<SessionId> {
	const server = caseServer();
	const script = [callAnswer("codemode", { code: `return await tools.${tool}({});` }), "Closed."];
	const provider = await testModelProvider(
		server,
		{ workspace, by: await owner(server, context), script, name: `Faux ${uuidv7()}` },
		context,
	);
	return server.host.root(async (ctx) => {
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{
				workspace,
				name: "Closing",
				input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
				by: { kind: "plugin", plugin: PLUGIN },
			},
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
}

/** Writes to `session`'s agent. */
export async function writeTo(session: SessionId): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		await (await ctx.get(SessionControl, { session })).send(
			{
				text: "Close it.",
				author: { kind: "plugin", plugin: PLUGIN, name: "Test" },
				requestId: uuidv7(),
				whenBusy: "followUp",
			},
			ctx,
		);
	}, context);
}
