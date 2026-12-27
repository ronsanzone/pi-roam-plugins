// "Ask the agent": puts a person's open comments into the chat of the session the draft is in, as their own message,
// which names the draft. Only comments whose last word is a person's: one the agent answered waits for them.

import { Button } from "@earendil-works/elanor-react";
import { type SessionId, sessionOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { mentionPart, thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, useAction, useHeld, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import { type Comment, type DraftId, DraftKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./studio.module.css";

const NO_READ = [] as const;
const DRAFT_MENTION = thingMentionType(DraftKind);

type Asking = {
	readonly draft: { readonly workspace: WorkspaceId; readonly thing: DraftId };
	/** The draft's name. */
	readonly name: string;
	readonly comments: readonly Comment[];
};

/** Nothing outside a session, where there is no agent to ask. */
export function AskAgent(props: Asking) {
	const place = useWorkspace(props.draft.workspace, ["info"]);
	const session = place.kind === "ready" && place.held.data.info.kind === SessionWorkspace.name;
	return session ? <Ask {...props} session={sessionOf(props.draft.workspace)} /> : null;
}

/** A comment as it was asked about: a word more makes it one to ask about again. */
const wordOf = ({ id, answers }: Comment) => `${id} ${answers.length}`;

function Ask({ draft, name, comments, session }: Asking & { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const main = useMainConversation(session);
	const conversation = main.kind === "ready" ? main.main : undefined;
	const hold = useHeld(AgentConversation, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	const send = hold.kind === "ready" ? hold.held.can.send : undefined;
	const action = useAction(send);
	const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
	const waiting = comments.filter(({ resolved, answers }) => !resolved && answers.at(-1)?.by.agent !== true);
	const toAsk = waiting.filter((comment) => !asked.has(wordOf(comment)));
	if (send === undefined || waiting.length === 0) return null;
	if (toAsk.length === 0) return <p className={styles.note}>{t("asked")}</p>;
	const ask = async () => {
		const lines = toAsk.map(({ about, text, answers }) => {
			const on = about === null ? t("wholeDraft") : `${t(about.side)}, ${t("colorName", about.color)}`;
			return `- ${on}: ${[text, ...answers.map((answer) => answer.text)].join(" / ")}`;
		});
		const sent = await action.run((ctx) =>
			send.submit(
				{
					parts: [t("askStart"), mentionPart(DRAFT_MENTION, draft, name), `${t("askEnd")}\n\n${lines.join("\n")}`],
					whenBusy: "followUp",
					requestId: uuidv7(),
				},
				ctx,
			),
		);
		if (sent.kind === "done") setAsked(new Set([...asked, ...toAsk.map(wordOf)]));
	};
	return (
		<div>
			<Button
				data-themes-ask=""
				density="compact"
				hierarchy="secondary"
				onClick={() => void ask()}
				pending={action.pending}
			>
				{t("askAgent", String(toAsk.length))}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}
