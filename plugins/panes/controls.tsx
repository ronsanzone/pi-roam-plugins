// The end of each pane's tabs. Pi draws its ⋯ there on a desktop and on a phone alike; this stands in its place.

import { IconButton } from "@earendil-works/elanor-react";
import {
	ChoiceRow,
	type Command,
	DescriptionIcon,
	Menu,
	MoreHorizIcon,
	OpenInFullIcon,
	RowList,
	RowSheet,
	useCommand,
	useKindIcon,
	useMessages,
	useNarrowViewport,
	usePopup,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { useCommandsVersion } from "@earendil-works/pi-roam/v1/web/kit";
import type { PaneTabMenuProps } from "@earendil-works/pi-roam/v1/web/layout";
import { useEffect, useRef, useState } from "react";
import { useFull } from "./full.ts";
import { CloseFullscreenIcon, SplitDownIcon, SplitRightIcon } from "./icons.tsx";
import { KeyedButton } from "./keyed-button.tsx";
import { messages } from "./messages.ts";
import { type Edge, groupOf, newestHandler, ours, Split, split, splitFor, Zoom, zoom } from "./pane-commands.ts";
import { PhoneZoom, useDuoPlace } from "./phone-zoom.tsx";

export function Controls(props: PaneTabMenuProps) {
	return useNarrowViewport() ? <Phone {...props} /> : <Desk {...props} />;
}

function Desk({ tabs, shown, onShow }: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const [element, setElement] = useState<HTMLElement | null>(null);
	const group = groupOf(element);
	const { zoomed, focused } = useMarks(group);
	const alone = tabs.length === 1;
	return (
		<span data-panes-controls="" ref={setElement}>
			{tabs.length > 1 && !zoomed ? <List onShow={onShow} shown={shown} tabs={tabs} /> : null}
			{group === null ? null : (
				<>
					{zoomed ? null : (
						<>
							<SplitButton alone={alone} edge="right" focused={focused} group={group} />
							<SplitButton alone={alone} edge="down" focused={focused} group={group} />
						</>
					)}
					<KeyedButton
						data-lit={zoomed ? "" : undefined}
						data-panes-icon=""
						command={Zoom}
						data-panes-act="zoom"
						label={t(zoomed ? "restore" : "zoom")}
						more={zoomed ? <Behind /> : null}
						onClick={() => void zoom(group)}
					>
						{zoomed ? <CloseFullscreenIcon /> : <OpenInFullIcon />}
					</KeyedButton>
					{focused ? <Key act={() => void zoom(group)} command={Zoom} group={group} /> : null}
				</>
			)}
		</span>
	);
}

/** How many panes the zoomed one covers; read as the tooltip opens. */
function Behind() {
	const { t } = useMessages(messages);
	const count = document.querySelectorAll("[data-pane-group]:not([data-zoomed])").length;
	return count === 0 ? null : t("behind", count);
}

/**
 * Pi's own key for `command`, doing what the icon does. Of two handlers in one place Pi asks the newest, and it mounts
 * its own anew at times: this one then mounts again after it.
 */
function Key(props: { readonly command: Command; readonly group: HTMLElement; readonly act: () => void }) {
	useCommandsVersion();
	const own = useRef<unknown>(undefined);
	const [turn, setTurn] = useState(0);
	useEffect(() => {
		if (own.current !== undefined && newestHandler(props.group, props.command) !== own.current) {
			own.current = undefined;
			setTurn((now) => now + 1);
		}
	});
	return <Handler {...props} key={turn} own={own} />;
}

function Handler({ command, group, act, own }: Parameters<typeof Key>[0] & { readonly own: { current: unknown } }) {
	useCommand(command, ours(act));
	useEffect(() => {
		own.current = newestHandler(group, command);
	}, [group, command, own]);
	return null;
}

/** What Pi marks on a pane's element. */
function useMarks(group: HTMLElement | null): { readonly zoomed: boolean; readonly focused: boolean } {
	const [marks, setMarks] = useState({ zoomed: false, focused: false });
	useEffect(() => {
		if (group === null) return;
		const look = () =>
			setMarks({ zoomed: group.hasAttribute("data-zoomed"), focused: group.hasAttribute("data-focused") });
		look();
		const changes = new MutationObserver(look);
		changes.observe(group, { attributes: true, attributeFilter: ["data-zoomed", "data-focused"] });
		return () => changes.disconnect();
	}, [group]);
	return marks;
}

type SplitProps = {
	readonly edge: Edge;
	readonly group: HTMLElement;
	readonly focused: boolean;
	readonly alone: boolean;
};

/** Of several tabs the shown one goes to the new half. With one tab Pi has nothing to put there, so it asks what to open. */
function SplitButton({ edge, group, focused, alone }: SplitProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const label = t(edge === "right" ? "splitRight" : "splitDown");
	const icon = edge === "right" ? <SplitRightIcon /> : <SplitDownIcon />;
	const act = () => void split(group, edge);
	const props = { "data-panes-icon": "", command: Split[edge], "data-panes-act": `split-${edge}`, label };
	return (
		<>
			{alone ? (
				<Menu.Root popup={popup}>
					<KeyedButton {...props} render={(button) => <Menu.Trigger render={button} />}>
						{icon}
					</KeyedButton>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								<Choices edge={edge} group={group} />
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			) : (
				<KeyedButton {...props} onClick={act}>
					{icon}
				</KeyedButton>
			)}
			{focused ? (
				<Key act={alone ? () => popup.onOpenChange(true) : act} command={Split[edge]} group={group} />
			) : null}
		</>
	);
}

function Choices({ edge, group }: { readonly edge: Edge; readonly group: HTMLElement }) {
	const tabs = useSessionTabs();
	const iconOf = useKindIcon();
	if (tabs === undefined) return null;
	const open = (pick: Parameters<typeof tabs.open>[0]) => void splitFor(group, edge, () => tabs.open(pick));
	return (
		<>
			{tabs.entries.map(({ part, title, icon: Entry }) => (
				<Menu.Item icon={<Entry />} key={part} onClick={() => open({ kind: "part", part })}>
					{title}
				</Menu.Item>
			))}
			{tabs.things.kind === "ready"
				? tabs.things.rows.map(({ thing, name, kind }) => {
						const Kind = iconOf(kind);
						return (
							<Menu.Item icon={<Kind />} key={thing} onClick={() => open({ kind: "thing", thing })}>
								{name}
							</Menu.Item>
						);
					})
				: null}
		</>
	);
}

/** Pi's list of a pane's tabs. */
function List({ tabs, shown, onShow }: Omit<PaneTabMenuProps, "onClose">) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton aria-label={t("tabs")} data-panes-icon="" data-panes-list="" hierarchy="tertiary">
						<MoreHorizIcon />
					</IconButton>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						{tabs.map((tab) => {
							const Icon = tab.icon ?? DescriptionIcon;
							return (
								<Menu.Item
									aria-current={tab.pane === shown ? "true" : undefined}
									icon={<Icon />}
									key={tab.pane}
									onClick={() => onShow(tab.pane)}
								>
									{tab.title}
								</Menu.Item>
							);
						})}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

function Phone({ tabs, shown, onShow }: PaneTabMenuProps) {
	const { t } = useMessages(messages);
	const full = useFull();
	const place = useDuoPlace();
	const [open, setOpen] = useState(false);
	return (
		<span data-panes-controls="phone">
			<PhoneZoom place={place} />
			{place === null ? (
				<IconButton
					aria-label={t("zoom")}
					data-panes-act="zoom"
					hierarchy="tertiary"
					onClick={() => full.set(true)}
				>
					<OpenInFullIcon />
				</IconButton>
			) : null}
			{tabs.length > 1 ? (
				<IconButton aria-label={t("tabs")} hierarchy="tertiary" onClick={() => setOpen(true)}>
					<MoreHorizIcon />
				</IconButton>
			) : null}
			{open ? (
				<RowSheet
					Icon={ViewAgendaIcon}
					line={null}
					onClose={() => setOpen(false)}
					title={t("openTabs", tabs.length)}
				>
					{({ close }) => (
						<RowList>
							{tabs.map((tab) => (
								<ChoiceRow
									current={tab.pane === shown}
									Icon={tab.icon ?? DescriptionIcon}
									key={tab.pane}
									name={tab.title}
									onChoose={() => {
										close();
										onShow(tab.pane);
									}}
								/>
							))}
						</RowList>
					)}
				</RowSheet>
			) : null}
		</span>
	);
}
