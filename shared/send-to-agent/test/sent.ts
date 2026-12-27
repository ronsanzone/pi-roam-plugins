import type { ParamsOf, PluginName, SessionId, Static } from "@earendil-works/pi-roam/v1";
import { AgentConversation, type Send, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { answering } from "../../page-tests/answers.ts";

/** A real session in the case's Team. The page's person didn't make it: their role alone says what they may do there. */
export async function madeSession(page: Pick<ComponentPage, "things" | "team">, name: string): Promise<SessionId> {
	const by = { kind: "plugin", plugin: "pi.testing" as PluginName } as const;
	const kind = SessionWorkspace.name;
	return (await page.things.makeWorkspace({ kind, workspace: page.team, name, input: {}, by })) as string as SessionId;
}

/** Takes what the page sends to agents: no agent runs. `onSend` may refuse a message, or hold its answer back. */
export function takingSent(
	page: Pick<ComponentPage, "host">,
	onSend: (
		message: Static<typeof Send>,
		conversation: ParamsOf<typeof AgentConversation>["conversation"],
	) => void | Promise<void>,
): void {
	answering(page, AgentConversation, ({ conversation }) => ({
		submit: async (message) => {
			await onSend(message, conversation);
			return null;
		},
	}));
}
