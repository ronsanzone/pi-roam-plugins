// A bot's line under its name, in the sidebar and in its sheet.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { messages } from "./messages.ts";
import type { Bot } from "./use-bot.ts";

/** A bot's line under its name: which chat its mood comes from, else since when it is free. */
export function Status({ bot: { main, standing, lastAt } }: { readonly bot: Bot }) {
	const { t } = useMessages(messages);
	const { mood, chat, others } = standing;
	const elsewhere = chat !== undefined && chat.workspace !== main?.workspace;
	switch (mood) {
		case "working": {
			const where = elsewhere ? chat.name : t("working");
			return others === 0 ? where : t("workingMore", where, `${others}`);
		}
		case "answer":
			return elsewhere ? t("answerIn", chat.name) : t("answer");
		case "failed":
			return elsewhere ? t("failedIn", chat.name) : t("failed");
		case "idle":
		case "asleep":
			return (
				<>
					{t(mood === "idle" ? "free" : "quiet")}
					{lastAt === undefined ? null : (
						<>
							{" · "}
							<TimeAgo at={lastAt} />
						</>
					)}
				</>
			);
	}
}
