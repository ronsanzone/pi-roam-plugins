// The phone's buttons for zoom, drawn by a session's row of tabs (controls.tsx), so only while a session shows. In Duo's
// strip, where that keeps a place: zoom, and while zoomed also write. Elsewhere zoom is in the row of tabs, and what is
// left of it once zoomed stands over the chat's end.
import { IconButton } from "@earendil-works/elanor-react";
import { EditIcon, OpenInFullIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useFull } from "./full.ts";
import { CloseFullscreenIcon } from "./icons.tsx";
import { messages } from "./messages.ts";

export function PhoneZoom({ place }: { readonly place: Element | null }) {
	const { t } = useMessages(messages);
	const { on, set } = useFull();
	const write = () => {
		document.documentElement.setAttribute("data-panes-write", "");
		document
			.querySelector<HTMLElement>("[data-composer-field] [contenteditable], [data-composer-field] textarea")
			?.focus();
	};
	useEffect(() => {
		if (!on) return;
		const left = (event: FocusEvent) => {
			if ((event.target as Element).closest?.("[data-composer]"))
				document.documentElement.removeAttribute("data-panes-write");
		};
		document.addEventListener("focusout", left);
		return () => document.removeEventListener("focusout", left);
	}, [on]);
	const out = (
		<IconButton
			aria-label={t(on ? "restore" : "zoom")}
			aria-pressed={on}
			data-panes-act="zoom"
			onClick={() => set(!on)}
		>
			{on ? <CloseFullscreenIcon /> : <OpenInFullIcon />}
		</IconButton>
	);
	const pen = (
		<IconButton aria-label={t("write")} data-panes-act="write" onClick={write}>
			<EditIcon />
		</IconButton>
	);
	if (place !== null)
		return createPortal(
			<>
				{out}
				{on ? pen : null}
			</>,
			place,
		);
	if (!on) return null;
	return createPortal(
		<div data-panes-pill="">
			{pen}
			{out}
		</div>,
		document.body,
	);
}

/** The place Duo's strip keeps for this, while that is on the page. */
export function useDuoPlace(): Element | null {
	const [place, setPlace] = useState<Element | null>(null);
	useEffect(() => {
		const look = () => setPlace(document.querySelector("[data-panes-place]"));
		look();
		const changes = new MutationObserver(look);
		changes.observe(document.body, { childList: true });
		return () => changes.disconnect();
	}, []);
	return place;
}
