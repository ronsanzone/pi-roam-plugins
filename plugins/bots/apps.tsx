// A bot's apps: what lives in its project itself and has a view of its own (a widget, a document, a board). There is
// no list to keep: moving a thing from a chat to the bot's project makes it an app, and every chat of the bot has it.
import type { ManagedRow, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ChatBubbleIcon,
	RowSheet,
	useLinks,
	useManagedThings,
	useMessages,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { ThingPages } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect } from "react";
import styles from "./bots.module.css";
import { Face } from "./face.tsx";
import { messages } from "./messages.ts";
import { signOf } from "./rules.ts";
import { Status } from "./status.tsx";
import type { Bot } from "./use-bot.ts";

const HERE = { from: "here" } as const;

export type App = { readonly thing: ThingId; readonly row: ManagedRow; readonly name: string };

/** The apps of the bot at `project`, in the order they were made: they keep their places. */
export function useApps(project: WorkspaceId): readonly App[] {
	const things = useManagedThings(project, HERE);
	const pages = useRegistry(ThingPages);
	if (things.kind !== "ready") return [];
	return things.rows
		.filter((row) => row.letIn && !row.hidden && (pages?.get(row.kind)?.value.views.length ?? 0) > 0)
		.sort((a, b) => (a.thing < b.thing ? -1 : 1))
		.map((row) => ({ thing: row.thing, row, name: row.name }));
}

export function AppSign({ name }: { readonly name: string }) {
	return (
		<span aria-hidden="true" className={styles.sign}>
			{signOf(name)}
		</span>
	);
}

/** A bot's apps under its row in the sidebar. */
export function AppChips({
	apps,
	project,
	path,
	model,
}: {
	readonly apps: readonly App[];
	readonly project: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly model: RailModel;
}) {
	if (apps.length === 0) return null;
	return (
		<div className={styles.chips} data-bot-apps="">
			{apps.map((app) => (
				<Chip app={app} key={app.thing} model={model} path={path} project={project} />
			))}
		</div>
	);
}

function Chip({
	app,
	project,
	path,
	model,
}: {
	readonly app: App;
	readonly project: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly model: RailModel;
}) {
	const links = useLinks();
	const { row } = app;
	const railRow: RailRow = { ...row, kind: "thing", workspace: project, thingKind: row.kind, kept: false, path };
	const selected = model.state.useSelected(railRow);
	useAppShown(selected);
	return (
		<a
			aria-current={selected ? "page" : undefined}
			className={styles.chip}
			href={links.href({ kind: "thing", workspace: project, thing: app.thing })}
		>
			<AppSign name={app.name} />
			<span className={styles.chipName}>{app.name}</span>
		</a>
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
					<div className={styles.tiles}>
						{apps.map((app) => (
							<a
								className={styles.tile}
								data-bot-app={app.thing}
								href={links.href({ kind: "thing", workspace: project, thing: app.thing })}
								key={app.thing}
							>
								<AppSign name={app.name} />
								<span className={styles.tileName}>{app.name}</span>
							</a>
						))}
					</div>
					<a
						className={styles.toChat}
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
