// A bot's apps: what lives in its project itself and has a view of its own (a widget, a document, a board). There is
// no list to keep: moving a thing from a chat to the bot's project makes it an app, and every chat of the bot has it.
import { SideNavigation } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ChatBubbleIcon,
	RowSheet,
	useKindIcon,
	useLinks,
	useManagedThings,
	useMessages,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { ThingPages } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentType, useLayoutEffect, useMemo } from "react";
import styles from "./bots.module.css";
import { Face } from "./face.tsx";
import { appIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { Status } from "./status.tsx";
import type { Bot } from "./use-bot.ts";

const HERE = { from: "here" } as const;

export type App = { readonly thing: ThingId; readonly name: string; readonly Icon: ComponentType };

const inOrder = (a: { readonly thing: ThingId }, b: { readonly thing: ThingId }) => (a.thing < b.thing ? -1 : 1);

/** The apps of the bot at `project`, in the order they were made: they keep their places. */
export function useApps(project: WorkspaceId): readonly App[] {
	const things = useManagedThings(project, HERE);
	const pages = useRegistry(ThingPages);
	const iconOf = useKindIcon();
	if (things.kind !== "ready") return [];
	return things.rows
		.filter((row) => row.letIn && !row.hidden && (pages?.get(row.kind)?.value.views.length ?? 0) > 0)
		.sort(inOrder)
		.map((row) => ({ thing: row.thing, name: row.name, Icon: appIcon(row.kind, row.name, iconOf(row.kind)) }));
}

type ThingRow = Extract<RailRow, { readonly kind: "thing" }>;

/** A bot's apps under its row in the sidebar: the rail's own rows, menu and all, each with its app's icon. */
export function AppRows({ row, model }: { readonly row: RailRow; readonly model: RailModel }) {
	const { workspace, path } = row;
	const things = model.things(workspace, path, model.source.useThings(workspace), model.source.useGrouping());
	const apps = useMemo((): RailModel => ({ ...model, look: (each) => lookOf(each, model) }), [model]);
	if (things.kind !== "ready" || things.content.length === 0) return null;
	return (
		<SideNavigation.List className={styles.apps} data-bot-apps="">
			{[...things.content].sort(inOrder).map((each) => (
				<AppRow key={each.thing} model={apps} row={each} />
			))}
		</SideNavigation.List>
	);
}

function lookOf(row: RailRow, model: RailModel): ReturnType<RailModel["look"]> {
	const look = model.look(row);
	if (row.kind !== "thing" || look.icon.kind !== "kind") return look;
	return { ...look, icon: { kind: "kind", component: appIcon(row.thingKind, row.name, look.icon.component) } };
}

function AppRow({ row, model }: { readonly row: ThingRow; readonly model: RailModel }) {
	useAppShown(model.state.useSelected(row));
	return (
		<SideNavigation.Item>
			<RailRowView model={model} row={row} />
		</SideNavigation.Item>
	);
}

/** Says on the page that an app is what it shows, for the stylesheet: a widget there has no frame around it. */
function useAppShown(shown: boolean): void {
	useLayoutEffect(() => {
		if (!shown) return;
		document.documentElement.toggleAttribute("data-bot-app-shown", true);
		return () => document.documentElement.removeAttribute("data-bot-app-shown");
	}, [shown]);
}

/** What a press on the bot opens: its apps, and the way to its chat. */
export function BotSheet({
	bot,
	name,
	project,
	apps,
	onClose,
}: {
	readonly bot: Bot;
	readonly name: string;
	readonly project: WorkspaceId;
	readonly apps: readonly App[];
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<RowSheet
			data={{ "data-bot-sheet": "" }}
			Icon={() => <Face mood={bot.standing.mood} turn={0} />}
			line={<Status bot={bot} />}
			onClose={onClose}
			title={name}
		>
			{() => (
				<>
					{apps.map(({ thing, name: app, Icon }) => (
						<a
							className={styles.sheetRow}
							data-bot-app={thing}
							href={links.href({ kind: "thing", workspace: project, thing })}
							key={thing}
						>
							<Icon />
							<span className={styles.barName}>{app}</span>
						</a>
					))}
					<a
						className={styles.sheetRow}
						data-bot-chat=""
						href={links.href({ kind: "workspace", workspace: bot.main?.workspace ?? project })}
					>
						<ChatBubbleIcon />
						{t("chatWith", name)}
					</a>
				</>
			)}
		</RowSheet>
	);
}
