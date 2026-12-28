// A session's panes on a phone, where one fills the screen at a time. Drawn by the session's row of tabs (controls.tsx),
// so only while a session shows. Closed, an iPhone Duo has no row: each open pane has a button in the place its strip
// keeps for them (Duo's `data-panes-place`). Any other phone has one row for all: the way to the sidebar, the tabs, Pi's
// + and ⋯.
import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ChatBubbleIcon,
	ChoiceRow,
	CloseIcon,
	DescriptionIcon,
	EditIcon,
	MenuIcon,
	MoreHorizIcon,
	Popover,
	RowList,
	RowSheet,
	useMessages,
	usePopup,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import type { PaneTabMenuProps } from "@earendil-works/pi-roam/v1/web/layout";
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { isReading, write } from "./bars.ts";
import { messages } from "./messages.ts";

type Tab = PaneTabMenuProps["tabs"][number];

export function PhoneRow(props: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const place = useDuoPlace();
	const several = props.tabs.length > 1;
	return (
		<>
			{place === null ? (
				<IconButton aria-label={t("sidebar")} data-panes-rail="" hierarchy="tertiary" onClick={openSidebar}>
					<MenuIcon />
				</IconButton>
			) : null}
			{several ? (
				<span data-panes-controls="phone">
					<TabSheet {...props} />
				</span>
			) : null}
			{place !== null && several ? createPortal(<PaneButtons {...props} side="left" />, place) : null}
			{place === null ? createPortal(<Pill {...props} />, document.body) : null}
		</>
	);
}

/** Pi's own button stands in the title row, which is hidden. */
const openSidebar = () => document.querySelector<HTMLElement>("[data-coding-rail-open]")?.click();

/** While the bars are gone (bars.ts): the open panes and a pen, by the thumb. The Duo has its strip. */
function Pill(props: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const { tabs, shown, onShow } = props;
	const chat = tabs.find((tab) => !tab.closable)?.pane;
	const pen = () => {
		if (chat !== undefined && chat !== shown) flushSync(() => onShow(chat));
		write();
	};
	return (
		<nav aria-label={t("tabs")} data-panes-pill="">
			{tabs.length > 1 ? (
				<>
					<PaneButtons {...props} side="top" />
					<span data-panes-line="" />
				</>
			) : null}
			<IconButton aria-label={t("write")} data-panes-write="" hierarchy="tertiary" onClick={pen}>
				<EditIcon />
			</IconButton>
		</nav>
	);
}

/** What fits in the strip. */
const MOST = 5;

/** One button for each open pane; of more than fit, the last leads to all. */
function PaneButtons(props: PaneTabMenuProps & { readonly side: "left" | "top" }) {
	const { tabs, shown, onShow, onClose } = props;
	const letters = lettersOf(tabs);
	const some = tabs.length > MOST ? tabs.slice(0, MOST - 1) : tabs;
	const current = tabs.find((tab) => tab.pane === shown);
	const seen = current === undefined || some.includes(current) ? some : [...some.slice(0, -1), current];
	return (
		<>
			{seen.map((tab) => (
				<PaneButton
					current={tab.pane === shown}
					key={tab.pane}
					letter={letters.get(tab.pane)}
					onClose={() => onClose([tab.pane])}
					onShow={() => onShow(tab.pane)}
					side={props.side}
					tab={tab}
				/>
			))}
			{tabs.length > MOST ? <TabSheet {...props} /> : null}
		</>
	);
}

const iconOf = (tab: Tab) => tab.icon ?? (tab.closable ? DescriptionIcon : ChatBubbleIcon);

/** Panes that would look the same carry the first letter of their name, or their number where that is the same too. */
function lettersOf(tabs: readonly Tab[]): ReadonlyMap<Tab["pane"], string> {
	const letters = new Map<Tab["pane"], string>();
	for (const same of Map.groupBy(tabs, iconOf).values()) {
		if (same.length < 2) continue;
		const first = same.map((tab) => [...tab.title.trim()][0]?.toLocaleUpperCase() ?? "");
		const tell = new Set(first).size === first.length;
		for (const [at, tab] of same.entries()) letters.set(tab.pane, tell ? first[at]! : String(at + 1));
	}
	return letters;
}

const LONG = 450;

/** Shows its pane. Pressed again, or held, it says the pane's name and offers to close it. */
function PaneButton(props: {
	readonly tab: Tab;
	readonly current: boolean;
	readonly letter: string | undefined;
	readonly side: "left" | "top";
	readonly onShow: () => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { tab, current, letter } = props;
	const popup = usePopup();
	const button = useRef<HTMLButtonElement>(null);
	const press = useRef({ timer: 0 as ReturnType<typeof setTimeout> | 0, x: 0, y: 0, held: false });
	const Icon = iconOf(tab);
	const letGo = useCallback(() => clearTimeout(press.current.timer), []);
	useEffect(() => letGo, [letGo]);
	const down = (event: PointerEvent) => {
		const now = press.current;
		letGo();
		Object.assign(now, { x: event.clientX, y: event.clientY, held: false });
		if (!tab.closable) return;
		now.timer = setTimeout(() => {
			now.held = true;
			popup.onOpenChange(true);
		}, LONG);
	};
	const move = (event: PointerEvent) => {
		if (Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10) letGo();
	};
	return (
		<>
			<IconButton
				aria-current={current ? "true" : undefined}
				aria-label={tab.title}
				data-panes-go={tab.pane}
				hierarchy="tertiary"
				onClick={() => {
					letGo();
					// The press that was held has opened the card already.
					if (press.current.held) press.current.held = false;
					else if (!current) props.onShow();
					// The chat's own, while its message box is away: it brings the box, with the caret in it.
					else if (!tab.closable && isReading()) write();
					else if (tab.closable) popup.onOpenChange(true);
				}}
				onContextMenu={(event) => event.preventDefault()}
				onPointerCancel={letGo}
				onPointerDown={down}
				onPointerLeave={letGo}
				onPointerMove={move}
				ref={button}
			>
				<Icon />
				{letter === undefined ? null : (
					<span aria-hidden="true" data-panes-letter="">
						{letter}
					</span>
				)}
				{tab.unseen && !current ? <span aria-hidden="true" data-panes-new="" /> : null}
			</IconButton>
			<Popover.Root popup={popup}>
				<Popover.Portal>
					<Popover.Positioner align="center" anchor={button} side={props.side} sideOffset={10}>
						<Popover.Popup data-panes-popup="" initialFocus={false}>
							<div data-panes-card="">
								<span>{tab.title}</span>
								<Button
									hierarchy="secondary"
									iconStart={<CloseIcon />}
									onClick={() => {
										popup.onOpenChange(false);
										props.onClose();
									}}
								>
									{t("close")}
								</Button>
							</div>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</>
	);
}

/** ⋯: every open pane, and closing them. */
function TabSheet({ tabs, shown, onShow, onClose }: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const current = tabs.find((tab) => tab.pane === shown);
	const others = tabs.filter((tab) => tab.closable && tab.pane !== shown);
	const actions = [
		...(current?.closable ? [{ label: t("closeOne", current.title), panes: [current.pane] }] : []),
		...(others.length > 0 && current?.closable
			? [{ label: t("closeOthers"), panes: others.map((tab) => tab.pane) }]
			: []),
		...(others.length > 0 && !current?.closable
			? [{ label: t("closeAll"), panes: others.map((tab) => tab.pane) }]
			: []),
	];
	return (
		<>
			<IconButton aria-haspopup="dialog" aria-label={t("tabs")} hierarchy="tertiary" onClick={() => setOpen(true)}>
				<MoreHorizIcon />
			</IconButton>
			{open ? (
				<RowSheet
					Icon={ViewAgendaIcon}
					line={null}
					onClose={() => setOpen(false)}
					title={t("openTabs", tabs.length)}
				>
					{({ close }) => (
						<>
							<RowList>
								{tabs.map((tab) => (
									<ChoiceRow
										current={tab.pane === shown}
										Icon={iconOf(tab)}
										key={tab.pane}
										name={tab.title}
										onChoose={() => {
											close();
											onShow(tab.pane);
										}}
									/>
								))}
							</RowList>
							{actions.length === 0 ? null : (
								<RowList>
									{actions.map(({ label, panes }) => (
										<ActionRow
											key={label}
											label={label}
											onChoose={() => {
												close();
												onClose(panes);
											}}
											plain
										/>
									))}
								</RowList>
							)}
						</>
					)}
				</RowSheet>
			) : null}
		</>
	);
}

/** The place Duo's strip keeps for the panes, while that is on the page. */
function useDuoPlace(): Element | null {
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
