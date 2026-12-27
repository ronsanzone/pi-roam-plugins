// The buttons beside the clock. They are the shown chat's own: the way to the sidebar, what can stand beside the chat,
// and the rest about it behind ⋯. What is the whole Pi's (New, Search, Inbox, the bots) stands in the sidebar alone, so
// nothing is there twice; a dot on the sidebar's button says when something in it waits.
import { IconButton, Popover as Panel } from "@earendil-works/elanor-react";
import {
	ChoiceRow,
	DockToRightIcon,
	GroupIcon,
	InfoIcon,
	MoreHorizIcon,
	RowList,
	useKindIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { messages } from "./messages.ts";

const press = (...controls: readonly string[]) => {
	for (const control of controls) {
		const found = document.querySelector<HTMLElement>(control);
		if (found !== null) return found.click();
	}
};

/** An element one part of the page draws and another fills: the chat's group in the bar, the facts in ⋯. */
function slot() {
	let element: HTMLElement | null = null;
	const waiting = new Set<() => void>();
	return {
		fill: (next: HTMLElement | null) => {
			element = next;
			for (const call of waiting) call();
		},
		use: () =>
			useSyncExternalStore(
				(call) => {
					waiting.add(call);
					return () => waiting.delete(call);
				},
				() => element,
			),
	};
}
const chatGroup = slot();
const facts = slot();

export function StripBar() {
	const { t } = useMessages(messages);
	const { shown, waiting } = useStrip();
	if (!shown) return null;
	return createPortal(
		<nav aria-label={t("strip")} data-duo-bar="">
			<div data-duo-group="">
				<IconButton
					aria-label={waiting ? t("sidebarWaiting") : t("sidebar")}
					onClick={() => press("[data-coding-rail-open]", "[data-coding-rail-collapse]")}
				>
					<DockToRightIcon />
					{waiting ? <span aria-hidden="true" data-duo-badge="" /> : null}
				</IconButton>
			</div>
			<div data-duo-group="" ref={chatGroup.fill} />
		</nav>,
		document.body,
	);
}

/** The chat's own buttons, declared in its composer and drawn in the bar. */
export function ChatButtons() {
	const { t } = useMessages(messages);
	const group = chatGroup.use();
	const tabs = useSessionTabs();
	const iconOf = useKindIcon();
	if (group === null || tabs === undefined) return null;
	const things = tabs.things.kind === "ready" ? tabs.things.rows : [];
	const info = tabs.entries.find((entry) => /session-info$/.test(entry.part));
	return (
		<>
			{createPortal(
				<>
					<Side icon={<DockToRightIcon data-duo-mirrored="" />} label={t("openBeside")}>
						{(close) => (
							<RowList>
								{tabs.entries
									.filter((entry) => entry !== info)
									.map(({ part, title, icon }) => (
										<ChoiceRow
											Icon={icon}
											key={part}
											name={title}
											onChoose={() => {
												close();
												tabs.open({ kind: "part", part });
											}}
										/>
									))}
								{things.map(({ thing, name, kind }) => (
									<ChoiceRow
										Icon={iconOf(kind)}
										key={thing}
										name={name}
										onChoose={() => {
											close();
											tabs.open({ kind: "thing", thing });
										}}
									/>
								))}
							</RowList>
						)}
					</Side>
					<Side icon={<MoreHorizIcon />} label={t("aboutChat")}>
						{(close) => (
							<>
								<div data-duo-facts="" ref={facts.fill} />
								<RowList>
									<ChoiceRow
										Icon={GroupIcon}
										name={t("share")}
										onChoose={() => {
											close();
											press("[data-coding-here-share]");
										}}
									/>
									{info === undefined ? null : (
										<ChoiceRow
											Icon={InfoIcon}
											name={info.title}
											onChoose={() => {
												close();
												tabs.open({ kind: "part", part: info.part });
											}}
										/>
									)}
								</RowList>
							</>
						)}
					</Side>
				</>,
				group,
			)}
		</>
	);
}

/** A button of the bar and the panel it opens beside itself. */
function Side({
	icon,
	label,
	children,
}: {
	readonly icon: ReactNode;
	readonly label: string;
	readonly children: (close: () => void) => ReactNode;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Panel.Root onOpenChange={setOpen} open={open}>
			<Panel.Trigger render={<IconButton aria-label={label} />}>{icon}</Panel.Trigger>
			<Panel.Portal>
				<Panel.Positioner align="start" side="left" sideOffset={10}>
					<Panel.Popup data-duo-panel="">{children(() => setOpen(false))}</Panel.Popup>
				</Panel.Positioner>
			</Panel.Portal>
		</Panel.Root>
	);
}

/** The row under the message box: beside the strip its parts stand in ⋯, and the text gets the row. */
export function Footer(props: ComposerFooterViewProps) {
	const { t } = useMessages(messages);
	const strip = useSyncExternalStore(followStrip, () => document.documentElement.hasAttribute("data-duo-strip"));
	const place = facts.use();
	const { BuiltIn, pickers, location, figures } = props;
	if (!strip) return <BuiltIn {...props} />;
	if (place === null) return null;
	return createPortal(
		<dl>
			<dt>{t("model")}</dt>
			<dd>{pickers}</dd>
			<dt>{t("worksIn")}</dt>
			<dd>{location}</dd>
			<dt>{t("used")}</dt>
			<dd>{figures}</dd>
		</dl>,
		place,
	);
}

const followStrip = (changed: () => void) => {
	const watch = new MutationObserver(changed);
	watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-duo-strip"] });
	return () => watch.disconnect();
};

/** Whether the page has the strip and the coding app to serve, and whether something waits in the sidebar. */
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
		const stop = followStrip(soon);
		soon();
		return () => {
			cancelAnimationFrame(frame);
			changes.disconnect();
			stop();
		};
	}, []);
	return state;
}
