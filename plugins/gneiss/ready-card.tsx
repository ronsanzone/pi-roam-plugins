// What an agent's `ready` leaves in the chat: that a change can be read, and the way to it.
import { Button, FileCard } from "@earendil-works/elanor-react";
import { agentTool, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { LayersIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ItemCall, toolCard, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { placeOf } from "./place.ts";
import { MapPane } from "./web-token.ts";

interface Called {
	readonly subject?: unknown;
	readonly details?: unknown;
}
/** The review a call opened a round of: a script that is over keeps its calls' subjects alone. */
function reviewOf(call: Called): { review: string; round: number } | undefined {
	for (const from of [call.subject, call.details]) {
		const said = from as { review?: unknown; round?: unknown } | null | undefined;
		if (typeof said?.review === "string" && typeof said.round === "number")
			return { review: said.review, round: said.round };
	}
	return undefined;
}
const address = (review: string) => placeOf(`review:${review}`, undefined);

/** `idle`: no map is up, so that one that opens by itself takes nothing from anybody. */
export function readyCard(self: FacetSelf, idle: () => boolean): void {
	toolCard(self, agentTool(ToolsKind.name, "ready"), {
		describe: () => ({ kind: "tool", verb: messages.message("cardReady") }),
		running: () => ({ kind: "tool", verb: messages.message("cardReadying") }),
		summary: (count) => ({ message: messages.message("cardReadyMany", count), count }),
		standalone: true,
		item: ReadyCard,
		arrived: (call, { side }) => {
			const said = reviewOf(call);
			if (said && side && idle()) side.open(MapPane, address(said.review), { focus: false });
		},
	});
}

function ReadyCard({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const said = reviewOf(call);
	if (said === undefined) return null;
	const { args } = call;
	const given = (args.kind === "object" ? args.value : {}) as { title?: string; summary?: string };
	return (
		<FileCard.Root data-gneiss-ready={said.review}>
			<FileCard.Icon>
				<LayersIcon />
			</FileCard.Icon>
			<FileCard.Title>{given.title ?? given.summary?.split("\n")[0] ?? t("cardFirst")}</FileCard.Title>
			{said.round > 1 && <FileCard.Description>{t("cardAgain", said.round)}</FileCard.Description>}
			{side && (
				<FileCard.Actions>
					<Button onClick={() => side.open(MapPane, address(said.review))}>{t("cardOpen")}</Button>
				</FileCard.Actions>
			)}
		</FileCard.Root>
	);
}
