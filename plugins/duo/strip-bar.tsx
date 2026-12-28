// The buttons beside the clock. They are the shown chat's own: the way to the sidebar, what can stand beside the chat,
// and the rest about it behind ⋯. What is the whole Pi's (New, Search, Inbox) stands in the sidebar alone; a dot on the
// sidebar's button says when something in it waits. Two places are other plugins' to fill. At the foot stands the bot
// (`data-bot-place`, Bots), also while the sidebar shows him; a keyboard moves him up. Below the chat's buttons stand one
// or two of the panes' (`data-panes-place`, Panes): the zoom, pressed while something is zoomed.
import { IconButton, Popover as Panel } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ChoiceRow,
	DockToRightIcon,
	ErrorLine,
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
import { followRoom, roomNow } from "./room.ts";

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
const STRIP = "data-duo-strip";

/** Pi's own buttons for the sidebar: closed ☰ in the title bar, open the one at its foot. */
const SIDEBAR = ["[data-coding-rail-open]", "[data-coding-rail-collapse]"] as const;

/** Pi's button that invites people to a session of one's own: there for who may share, while nobody else is in it. */
const SHARE = "[data-coding-here-share]";

/** A hook that is true in the first of those using it: a session can show a subagent beside itself, and one has the bar. */
function firstOf(): () => boolean {
	const all = new Set<object>();
	const heard = new Set<() => void>();
	const tell = () => {
		for (const call of heard) call();
	};
	const follow = (call: () => void) => {
		heard.add(call);
		return () => {
			heard.delete(call);
		};
	};
	return function useFirst() {
		const [self] = useState(() => ({}));
		useEffect(() => {
			all.add(self);
			tell();
			return () => {
				all.delete(self);
				tell();
			};
		}, [self]);
		return useSyncExternalStore(follow, () => all.values().next().value === self);
	};
}
const useFirst = firstOf();
const useFirstFooter = firstOf();

const chatGroup = slot();
const facts = slot();

export function StripBar() {
	const { t } = useMessages(messages);
	const { shown, waiting, sidebar } = useStrip();
	useEffect(() => {
		const root = document.documentElement;
		root.toggleAttribute("data-duo-buttons", shown);
		return () => root.removeAttribute("data-duo-buttons");
	}, [shown]);
	const [bar, setBar] = useState<HTMLElement | null>(null);
	useEffect(() => (bar === null ? undefined : giveWay(bar)), [bar]);
	if (!shown) return null;
	return createPortal(
		<nav aria-label={t("strip")} data-duo-bar="" ref={setBar}>
			<div data-duo-group="">
				{sidebar ? (
					<IconButton aria-label={waiting ? t("sidebarWaiting") : t("sidebar")} onClick={() => press(...SIDEBAR)}>
						<DockToRightIcon />
						{waiting ? <span aria-hidden="true" data-duo-badge="" /> : null}
					</IconButton>
				) : null}
			</div>
			<div data-duo-group="" ref={chatGroup.fill} />
			<div data-duo-group="" data-panes-place="" />
			<div data-bot-place="" data-duo-group="" />
		</nav>,
		document.body,
	);
}

/**
 * Fits `bar` into the room a keyboard leaves, until the answer is called: groups go whole, the bot first, then the
 * panes' place, then the chat's buttons, and the rest closes up. The way to the sidebar stays, and so does the way out
 * of a zoom: a panes' place with something pressed in it.
 */
function giveWay(bar: HTMLElement): () => void {
	const look = () => {
		const room = roomNow();
		bar.style.setProperty("--duo-room", `${room}px`);
		const [, chat, panes, bot] = bar.children;
		const zoomed = panes?.querySelector("[aria-pressed=true]") != null;
		const going = zoomed ? [bot, chat] : [bot, panes, chat];
		for (const group of bar.children) group.removeAttribute("data-duo-covered");
		// Drawn in one go: nothing shows between a look and its end.
		for (const group of going) {
			const last = [...bar.children].filter((each) => each.getClientRects().length > 0).at(-1);
			if (last === undefined || last.getBoundingClientRect().bottom <= room) break;
			group?.setAttribute("data-duo-covered", "");
		}
	};
	const sizes = new ResizeObserver(look);
	sizes.observe(bar);
	for (const group of bar.children) sizes.observe(group);
	const pressed = new MutationObserver(look);
	pressed.observe(bar, { attributes: true, attributeFilter: ["aria-pressed"], childList: true, subtree: true });
	const stop = followRoom(look);
	return () => {
		sizes.disconnect();
		pressed.disconnect();
		stop();
	};
}

/** The chat's own buttons, declared in its composer and drawn in the bar. */
export function ChatButtons() {
	const { t } = useMessages(messages);
	const group = chatGroup.use();
	const tabs = useSessionTabs();
	const iconOf = useKindIcon();
	const mine = useFirst();
	if (group === null || tabs === undefined || !mine) return null;
	const things = tabs.things.kind === "ready" ? tabs.things.rows : [];
	const beside = tabs.entries.length + things.length > 0 || tabs.make !== undefined;
	const info = tabs.entries.find((entry) => /session-info$/.test(entry.part));
	return (
		<>
			{createPortal(
				<>
					{beside ? (
						<Side icon={<DockToRightIcon data-duo-mirrored="" />} label={t("openBeside")}>
							{(close) => (
								<>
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
										{tabs.make === undefined ? null : (
											<ChoiceRow
												Icon={AddIcon}
												name={t("newThing")}
												onChoose={() => {
													close();
													tabs.make?.();
												}}
											/>
										)}
									</RowList>
									{tabs.things.kind === "failed" ? (
										<ErrorLine text={`${t("thingsFailed")} ${tabs.things.error}`} />
									) : null}
								</>
							)}
						</Side>
					) : null}
					<Side icon={<MoreHorizIcon />} label={t("aboutChat")}>
						{(close) => (
							<>
								<div data-duo-facts="" ref={facts.fill} />
								<RowList>
									{document.querySelector(SHARE) === null ? null : (
										<ChoiceRow
											Icon={GroupIcon}
											name={t("share")}
											onChoose={() => {
												close();
												press(SHARE);
											}}
										/>
									)}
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
	const strip = useSyncExternalStore(followStrip, () => document.documentElement.hasAttribute(STRIP));
	const place = facts.use();
	const inSession = useSessionTabs() !== undefined;
	const mine = useFirstFooter();
	const { BuiltIn, pickers, location, figures } = props;
	if (!strip || !inSession || !mine) return <BuiltIn {...props} />;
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
	watch.observe(document.documentElement, { attributes: true, attributeFilter: [STRIP] });
	return () => watch.disconnect();
};

type Strip = { readonly shown: boolean; readonly waiting: boolean; readonly sidebar: boolean };

/** Whether the page has the strip and the coding app to serve, and whether something waits in the sidebar. */
function useStrip(): Strip {
	const [state, setState] = useState<Strip>({ shown: false, waiting: false, sidebar: false });
	useEffect(() => {
		let frame = 0;
		const look = () => {
			frame = 0;
			const shown =
				document.documentElement.hasAttribute(STRIP) && document.querySelector("[data-coding-app]") !== null;
			const waiting = document.querySelector("[data-coding-inbox-badge]") !== null;
			// Another plugin's title bar may leave ☰ out: then there is nothing to press.
			const sidebar = document.querySelector(SIDEBAR.join()) !== null;
			setState((was) =>
				was.shown === shown && was.waiting === waiting && was.sidebar === sidebar
					? was
					: { shown, waiting, sidebar },
			);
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
