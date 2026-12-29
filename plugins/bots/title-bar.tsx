// The title bar while the sidebar is out of view (a phone, a collapsed sidebar): a bot's own chat is titled with its
// face, and every other chat has the bot's face at the bar's end, one press away. With an answer or a failure it comes
// down from there into the line over the message box (stand.ts), says for a moment what it is, and stands there until
// that is read. Where that line isn't there or has no room, it waits in the bar and says nothing: it covers nothing.
//
// A page with a place of its own for the bot (an element with `data-bot-place`: Duo's, beside an iPhone Duo's clock) has
// it there instead, in every chat and on every page, and it speaks from there.
import type { ChildRow, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { createPortal, useLinks, useLocate, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, TitleBarTitle, type TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";
import type { CodingScreenTitleProps } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useState, useSyncExternalStore } from "react";
import styles from "./bots.module.css";
import { Bubble } from "./bubble.tsx";
import { Face } from "./face.tsx";
import { messages } from "./messages.ts";
import { botsPlugin } from "./plugin.ts";
import type { Standing } from "./rules.ts";
import { useBeside, useStand } from "./stand.ts";
import { type Bot, isBot, useBot, useNoteRoot, useRootSeen, useSeen } from "./use-bot.ts";

const CHILDREN = ["children"] as const;
const FACE_ITEM = botsPlugin.id("face");
/** How long the bot speaks before it only stands there. */
const PEEK = 8_000;
/** The least room for its words (px): in less it stands there and says nothing. */
const SPEAKS = 112;

/** The children of `workspace`, none while they aren't in. */
function useChildren(workspace: WorkspaceId | undefined): readonly ChildRow[] {
	const hold = useWorkspace(workspace, CHILDREN);
	return hold.kind === "ready" ? (hold.held.data.children?.rows ?? NONE) : NONE;
}
const NONE: readonly ChildRow[] = [];

/** The bots right below `root` as the sidebar lists them; the bar shows the first. */
function useFirstBot(root: WorkspaceId | undefined): ChildRow | undefined {
	return useChildren(root)
		.filter((row) => row.kind === Project.name && isBot(row))
		.sort((a, b) => (a.workspace < b.workspace ? -1 : 1))[0];
}

const findPlace = () => document.querySelector("[data-bot-place]");
const followPlace = (changed: () => void) => {
	const watch = new MutationObserver(changed);
	watch.observe(document.body, { childList: true });
	return () => watch.disconnect();
};
/** The page's own place for the bot, where it has one. */
const usePlace = () => useSyncExternalStore(followPlace, findPlace);

/** The bot in the page's own place for it. */
export function PlacedBot() {
	const place = usePlace();
	const root = useRootSeen();
	const bot = useFirstBot(place === null ? undefined : root);
	return place === null || bot === undefined ? null : createPortal(<Placed bot={bot} />, place);
}

function Placed({ bot }: { readonly bot: ChildRow }) {
	return <BarFace bot={useBot(bot.name, useChildren(bot.workspace))} name={bot.name} project={bot.workspace} />;
}

/** The title of what the coding app shows (see the file's head); the built-in's wherever no bot is concerned. */
export function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	return shows.kind === "session" ? (
		<SessionTitle BuiltIn={BuiltIn} session={shows.session} />
	) : (
		<BuiltIn shows={shows} />
	);
}

function SessionTitle({
	session,
	BuiltIn,
}: {
	readonly session: SessionId;
	readonly BuiltIn: CodingScreenTitleProps["BuiltIn"];
}) {
	const shown = session as string as WorkspaceId;
	const located = useLocate({ kind: "workspace", workspace: shown });
	const root = located.kind === "ready" ? located.path[0]?.workspace : undefined;
	useNoteRoot(root);
	const first = useFirstBot(root);
	const builtIn = <BuiltIn shows={{ kind: "session", session }} />;
	return first === undefined ? builtIn : <WithBot bot={first} builtIn={builtIn} shown={shown} />;
}

function WithBot({
	bot: row,
	shown,
	builtIn,
}: {
	readonly bot: ChildRow;
	readonly shown: WorkspaceId;
	readonly builtIn: React.ReactNode;
}) {
	const bot = useBot(row.name, useChildren(row.workspace));
	const placed = usePlace() !== null;
	useSeen(
		bot.chats.find((each) => each.workspace === shown),
		true,
	);
	if (bot.main?.workspace === shown)
		return (
			<TitleBarTitle
				title={
					<span className={styles.barTitle} data-bot-title="">
						<Face bust mood={bot.standing.mood} turn={0} />
						<span className={styles.barName}>{row.name}</span>
					</span>
				}
			/>
		);
	if (placed) return builtIn;
	return (
		<>
			{builtIn}
			<TitleBarItem id={FACE_ITEM}>
				<BarFace bot={bot} name={row.name} project={row.workspace} session={shown} />
			</TitleBarItem>
		</>
	);
}

function BarFace({
	bot,
	name,
	project,
	session,
}: {
	readonly bot: Bot;
	readonly name: string;
	readonly project: WorkspaceId;
	/** The chat shown, whose message box it comes to with news; none where the page has a place for it. */
	readonly session?: string;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { main, standing, unread } = bot;
	// Its figure says these: a lifted hat, or a red face. The mark is for an answer in one chat while it works in another.
	const news = standing.mood === "answer" || standing.mood === "failed";
	const at = news ? `${standing.mood}:${standing.chat?.workspace}:${standing.chat?.touchedAt}` : undefined;
	const stand = useStand(session, at);
	const heard = session === undefined || (stand !== undefined && stand.room >= SPEAKS);
	const peeks = usePeek(at, heard);
	const face = (
		<span className={styles.bar} data-bot-bar="">
			<a
				aria-label={
					news ? `${t("goTo", name)}. ${t(standing.mood === "failed" ? "failed" : "answer")}` : t("goTo", name)
				}
				className={styles.barFace}
				href={links.href({ kind: "workspace", workspace: (news ? standing.chat : main)?.workspace ?? project })}
			>
				<Face bust mood={standing.mood} turn={0} />
				{unread && !news ? (
					<span className={styles.barMark}>
						<SessionMark status="unread" />
					</span>
				) : null}
			</a>
			{peeks && heard ? (
				session === undefined ? (
					<PlacedBubble standing={standing} />
				) : (
					<Bubble peek standing={standing} />
				)
			) : null}
		</span>
	);
	if (stand === undefined) return face;
	stand.element.style.setProperty("--bot-room", `${stand.room}px`);
	return createPortal(face, stand.element);
}

/** What it says from the page's own place: beside the subagents' summary where it would lie on it, else nothing. */
function PlacedBubble({ standing }: { readonly standing: Standing }) {
	const [element, setElement] = useState<HTMLElement | null>(null);
	const beside = useBeside(element);
	return (
		<Bubble
			beside={beside}
			hidden={beside !== undefined && beside < SPEAKS}
			peek
			place={setElement}
			standing={standing}
		/>
	);
}

/** Whether news `at` is fresh: for a moment once it is `heard`, not what already stood when the page opened. */
function usePeek(at: string | undefined, heard: boolean): boolean {
	const [first] = useState(at);
	const [over, setOver] = useState<string>();
	useEffect(() => {
		if (at === undefined || at === first || !heard) return;
		const timer = setTimeout(() => setOver(at), PEEK);
		return () => clearTimeout(timer);
	}, [at, first, heard]);
	return at !== undefined && at !== first && at !== over;
}

/** The built-in bar with the bot's face before the account; everything else as it was given. */
export function BarView(model: TitleBarViewProps) {
	const { BuiltIn, items, account } = model;
	const face = items.find((item) => item.id === FACE_ITEM);
	if (face === undefined) return <BuiltIn {...model} />;
	return (
		<BuiltIn
			{...model}
			account={
				<>
					{face.node}
					{account}
				</>
			}
			items={items.filter((item) => item !== face)}
		/>
	);
}
