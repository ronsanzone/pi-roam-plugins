// What the page's tests do on the case's server, in the test's process.
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, ids, owner, testModelProvider } from "@earendil-works/pi-roam/v1/testing";

/** Two test model providers in `workspace`, and a session there on the first one's model. */
export async function quotaSession(
	workspace: WorkspaceId,
): Promise<{ readonly session: SessionId; readonly providers: readonly [ProviderId, ProviderId] }> {
	const server = caseServer();
	const by = await owner(server, context);
	const first = await testModelProvider(server, { workspace, by, name: "First" }, context);
	const second = await testModelProvider(server, { workspace, by, name: "Second" }, context);
	const made = await server.host.root(
		async (ctx) =>
			makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					workspace,
					name: "Quota test",
					input: { model: { provider: first, model: ids.model("faux-1"), thinking: "off" } },
					by: { kind: "person", person: by.person },
				},
				ctx,
			),
		context,
	);
	return { session: sessionOf(made.workspace), providers: [first, second] };
}
