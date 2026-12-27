// The buttons beside the clock, as iOS stacks an app's own there: at the top the way to the sessions and a new chat, at
// the bottom, near the thumb, where one goes: the bot (duo.css), Search and Inbox. The same buttons in the same places
// closed and open. Each presses the sidebar's own control, which is mounted also while the sidebar is away.
import { IconButton } from "@earendil-works/elanor-react";
import { EditSquareIcon, InboxIcon, MenuIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandMenuButton } from "@earendil-works/pi-roam/v1/web/commands";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { messages } from "./messages.ts";

const press = (...controls: readonly string[]) => {
	for (const control of controls) {
		const found = document.querySelector<HTMLElement>(control);
		if (found !== null) return found.click();
	}
};

export function StripBar() {
	const { t } = useMessages(messages);
	const { shown, waiting } = useStrip();
	if (!shown) return null;
	return createPortal(
		<nav aria-label={t("strip")} data-duo-bar="">
			<div>
				<IconButton
					aria-label={t("sessions")}
					onClick={() => press("[data-coding-rail-open]", "[data-coding-rail-collapse]")}
				>
					<MenuIcon />
				</IconButton>
				<IconButton
					aria-label={t("newChat")}
					onClick={() => press("[data-coding-new]", "[data-coding-compact-top] button")}
				>
					<EditSquareIcon />
				</IconButton>
			</div>
			<div>
				<CommandMenuButton />
				<IconButton
					aria-label={waiting ? t("inboxWaiting") : t("inbox")}
					onClick={() => press("[data-coding-inbox-entry]")}
				>
					<InboxIcon />
					{waiting ? <span aria-hidden="true" data-duo-badge="" /> : null}
				</IconButton>
			</div>
		</nav>,
		document.body,
	);
}

/** Whether the page has the strip and the coding app to serve, and whether something waits in the Inbox. */
function useStrip(): { readonly shown: boolean; readonly waiting: boolean } {
	const [state, setState] = useState({ shown: false, waiting: false });
	useEffect(() => {
		let frame = 0;
		const look = () => {
			frame = 0;
			const shown =
				document.documentElement.hasAttribute("data-duo-strip") &&
				document.querySelector("[data-coding-app]") !== null;
			const waiting = document.querySelector("[data-coding-inbox-badge]") !== null;
			setState((was) => (was.shown === shown && was.waiting === waiting ? was : { shown, waiting }));
		};
		const soon = () => {
			if (frame === 0) frame = requestAnimationFrame(look);
		};
		const changes = new MutationObserver(soon);
		changes.observe(document.body, { childList: true, subtree: true });
		const strip = new MutationObserver(soon);
		strip.observe(document.documentElement, { attributes: true, attributeFilter: ["data-duo-strip"] });
		soon();
		return () => {
			cancelAnimationFrame(frame);
			changes.disconnect();
			strip.disconnect();
		};
	}, []);
	return state;
}
