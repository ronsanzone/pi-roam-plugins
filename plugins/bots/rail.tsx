// The sidebar's three groups: Bots, Projects and Chats. Bots draws its own rows. Projects and a bot's chats are the
// coding rail's own tree (`pi.coding.places`) over a model that gives it fewer rows, so folds, menus, drags and pins
// stay the rail's. Chats is a label above that tree, whose places the stylesheet leaves out while the label stands.
import { IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	FolderIcon,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	SettingsIcon,
	SmartToyIcon,
	useAction,
	useLinks,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailAction, RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { reasonOf, SessionMark, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useId, useMemo, useState } from "react";
import styles from "./bots.module.css";
import { Bubble } from "./bubble.tsx";
import { Face } from "./face.tsx";
import { messages } from "./messages.ts";
import { botsPlugin } from "./plugin.ts";
import { type Bot, isBot, markBot, useBot, useMarking, useNoteRoot, useOpen, useSeen } from "./use-bot.ts";

type SectionProps = { readonly root: WorkspaceId; readonly model: RailModel };
type PlaceRow = RailRow & { readonly kind: "workspace" };

/** The rail's own tree, as a section like any other. */
const PLACES = "pi.coding.places";
/** How many of a bot's chats show before "more". */
const FEW = 3;

const isPlace = (row: RailRow): row is PlaceRow => row.kind === "workspace";
const isBotRow = (row: PlaceRow): boolean => row.workspaceKind === Project.name && isBot(row);

/** The places right below the rail's root, bots and the others; none while the level isn't in. */
function usePlaces({ root, model }: SectionProps) {
	const level = model.source.useLevel(root, model.rootPath);
	const places = level.kind === "ready" ? model.level(level.value).places.filter(isPlace) : [];
	return {
		bots: places.filter(isBotRow).sort((a, b) => (a.workspace < b.workspace ? -1 : 1)),
		others: places.filter((row) => !isBotRow(row)),
	};
}

/** The rail's own tree over `model`, or nothing where another plugin took it out. */
function Tree({ root, model }: SectionProps) {
	const Places = model.sections.find((section) => section.part === PLACES)?.component;
	return Places === undefined ? null : <Places model={model} root={root} />;
}

function BotsSection({ root, model }: SectionProps) {
	const { t } = useMessages(messages);
	const label = useId();
	useMarking();
	useNoteRoot(root);
	const { bots } = usePlaces({ root, model });
	if (bots.length === 0) return null;
	return (
		<section aria-labelledby={label} data-bots="">
			<div className={styles.label} id={label}>
				{t("bots")}
			</div>
			{bots.map((row, turn) => (
				<BotItem key={row.workspace} model={model} row={row} turn={turn} />
			))}
		</section>
	);
}

function BotItem({ row, model, turn }: { readonly row: PlaceRow; readonly model: RailModel; readonly turn: number }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const level = model.source.useLevel(row.workspace, row.path);
	const held = level.kind === "ready" ? level.value : undefined;
	const bot = useBot(row.name, held?.children ?? []);
	const [open, setOpen] = useOpen(row.workspace);
	const { main, standing } = bot;
	const rows = held === undefined ? [] : model.level(held).sessions;
	const mainRow = rows.find((each) => each.workspace === main?.workspace) ?? row;
	const selected = model.state.useSelected(mainRow);
	const speaking = rows.find((each) => each.workspace === standing.chat?.workspace) ?? row;
	useSeen(standing.chat, model.state.useSelected(speaking));
	const others = bot.chats.length - (main === undefined ? 0 : 1);
	return (
		<div data-bot={row.workspace}>
			<div className={styles.bot} data-selected={selected ? "" : undefined}>
				<Face mood={standing.mood} turn={turn} />
				<a
					aria-current={selected ? "page" : undefined}
					className={styles.name}
					href={links.href({ kind: "workspace", workspace: main?.workspace ?? row.workspace })}
				>
					<span className={styles.title}>{row.name}</span>
					<span className={styles.status} data-bot-status="">
						<Status bot={bot} />
					</span>
				</a>
				<span className={styles.mark}>
					<Mark bot={bot} />
				</span>
				<BotMenu open={open} row={row} />
				{others === 0 ? null : (
					<IconButton
						aria-expanded={open}
						aria-label={t(open ? "hideChats" : "showChats", row.name)}
						className={styles.fold}
						density="compact"
						hierarchy="tertiary"
						onClick={() => setOpen(!open)}
					>
						{open ? null : <span className={styles.count}>{others}</span>}
						<span className={styles.chevron}>
							<KeyboardArrowDownIcon />
						</span>
					</IconButton>
				)}
			</div>
			<Bubble standing={standing} />
			{open && others > 0 ? <BotChats main={main?.workspace} model={model} others={others} row={row} /> : null}
		</div>
	);
}

/** A bot's line under its name: which chat its mood comes from, else since when it is free. */
function Status({ bot: { main, standing, lastAt } }: { readonly bot: Bot }) {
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

/** The rail's own marks at the row's end: an answer to read first, as the face and the bubble already show the work. */
function Mark({ bot: { standing, unread } }: { readonly bot: Bot }) {
	const presence = standing.chat?.row.presence;
	if (standing.mood === "failed" && presence?.kind === "present")
		return <SessionMark reason={reasonOf(presence)} status="failed" />;
	if (unread) return <SessionMark status="unread" />;
	return standing.mood === "working" ? <WorkingMark working /> : null;
}

/** A bot's own menu: what its project's row would offer that a bot needs; the rest is in its Settings. */
function BotMenu({ row, open }: { readonly row: PlaceRow; readonly open: boolean }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const popup = usePopup();
	const action = useAction();
	const place = { kind: "workspace", workspace: row.workspace } as const;
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("actions", row.name)}
						className={styles.more}
						data-bot-menu=""
						data-open={open ? "" : undefined}
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						<Menu.LinkItem closeOnClick href={links.href(place)} icon={<AddIcon />}>
							{t("newChat")}
						</Menu.LinkItem>
						<Menu.LinkItem closeOnClick href={links.href(place, { kind: "settings" })} icon={<SettingsIcon />}>
							{t("settings")}
						</Menu.LinkItem>
						<Menu.Item
							closeOnClick
							icon={<FolderIcon />}
							onClick={() => action.run(async (ctx) => void (await markBot(row.workspace, false, ctx)))}
						>
							{t("showAsProject")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** A bot's other chats: the rail's own tree over its project, without the chat its row opens. */
function BotChats({
	row,
	main,
	others,
	model,
}: {
	readonly row: PlaceRow;
	readonly main: WorkspaceId | undefined;
	readonly others: number;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const chats = useMemo(
		(): RailModel => ({
			...model,
			root: row.workspace,
			rootPath: row.path,
			level: (held) => {
				const level = model.level(held);
				if (level.workspace !== row.workspace) return level;
				const sessions = level.sessions.filter((each) => each.workspace !== main);
				return { ...level, sessions: all ? sessions : sessions.slice(0, FEW) };
			},
		}),
		[model, row, main, all],
	);
	return (
		<div className={styles.chats} data-bot-chats="">
			<Tree model={chats} root={row.workspace} />
			{others > FEW ? (
				<button className={styles.moreChats} onClick={() => setAll(!all)} type="button">
					{all ? t("fewer") : t("more", `${others - FEW}`)}
				</button>
			) : null}
		</div>
	);
}

/** Nothing of the root's own things: the tree below Chats lists them. */
const NO_THINGS = { kind: "ready", content: [], here: [], above: [], aboveCount: 0, hidden: [] } as const;

function ProjectsSection({ root, model }: SectionProps) {
	const { t } = useMessages(messages);
	const { others } = usePlaces({ root, model });
	const projects = useMemo(
		(): RailModel => ({
			...model,
			level: (held) => {
				const level = model.level(held);
				if (level.workspace !== root) return level;
				return { ...level, sessions: [], places: level.places.filter((row) => isPlace(row) && !isBotRow(row)) };
			},
			things: (workspace, ...rest) => (workspace === root ? NO_THINGS : model.things(workspace, ...rest)),
		}),
		[model, root],
	);
	if (others.length === 0) return null;
	return (
		<div data-bots-projects="">
			<div className={styles.label}>{t("projects")}</div>
			<Tree model={projects} root={root} />
		</div>
	);
}

/** The label of the rail's own tree; the stylesheet leaves the tree's places out below it. */
function ChatsLabel() {
	const { t } = useMessages(messages);
	return (
		<div className={styles.label} data-bots-chats="">
			{t("chats")}
		</div>
	);
}

// After Pinned (10), right before the tree (50).
export const SECTIONS: readonly CodingRailSection[] = [
	{ slot: "body", part: botsPlugin.id("bots"), order: 5, component: BotsSection },
	{ slot: "body", part: botsPlugin.id("projects"), order: 48, component: ProjectsSection },
	{ slot: "body", part: botsPlugin.id("chats"), order: 49, component: ChatsLabel },
];

/** On a project right below the rail's root: a bot has its own menu for the way back. */
export const SHOW_AS_BOT: RailAction = {
	id: botsPlugin.id("show-as-bot"),
	title: messages.message("showAsBot"),
	order: 70,
	icon: SmartToyIcon,
	appliesTo: (row) =>
		row.kind === "workspace" && row.workspaceKind === Project.name && row.path.length === 2 && !isBot(row),
	run: async (row, ctx) => {
		await markBot(row.workspace, true, ctx);
	},
};
