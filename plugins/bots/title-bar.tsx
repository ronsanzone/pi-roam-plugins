// The title bar while the sidebar is out of view (a phone, a collapsed sidebar): a bot's own chat is titled with its
// face, and every other chat has the bot's face at the bar's end, one press away, which drops its bubble for a moment
// when an answer or a failure comes in.
import type { ChildRow, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { useLinks, useLocate, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, TitleBarTitle, type TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";
import { type CodingScreenTitleProps, RailOpenItem } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { Fragment, useEffect, useState } from "react";
import styles from "./bots.module.css";
import { Bubble } from "./bubble.tsx";
import { Face } from "./face.tsx";
import { messages } from "./messages.ts";
import { botsPlugin } from "./plugin.ts";
import { type Bot, isBot, useBot, useSeen } from "./use-bot.ts";

const CHILDREN = ["children"] as const;
const FACE_ITEM = botsPlugin.id("face");
/** How long the bubble hangs from the face before only its mark stays. */
const PEEK = 8_000;

/** The children of `workspace`, none while they aren't in. */
function useChildren(workspace: WorkspaceId | undefined): readonly ChildRow[] {
	const hold = useWorkspace(workspace, CHILDREN);
	return hold.kind === "ready" ? (hold.held.data.children?.rows ?? NONE) : NONE;
}
const NONE: readonly ChildRow[] = [];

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
	const bots = useChildren(root)
		.filter((row) => row.kind === Project.name && isBot(row))
		.sort((a, b) => (a.workspace < b.workspace ? -1 : 1));
	const builtIn = <BuiltIn shows={{ kind: "session", session }} />;
	// One face in the bar: the first bot's, as the sidebar lists them.
	const [first] = bots;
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
	return (
		<>
			{builtIn}
			<TitleBarItem id={FACE_ITEM}>
				<BarFace bot={bot} name={row.name} project={row.workspace} />
			</TitleBarItem>
		</>
	);
}

function BarFace({ bot, name, project }: { readonly bot: Bot; readonly name: string; readonly project: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { main, standing, unread } = bot;
	const news = standing.mood === "answer" || standing.mood === "failed";
	const at = news ? `${standing.mood}:${standing.chat?.workspace}:${standing.chat?.touchedAt}` : undefined;
	const peeks = usePeek(at);
	return (
		<span className={styles.bar} data-bot-bar="">
			<a
				aria-label={t("goTo", name)}
				className={styles.barFace}
				href={links.href({ kind: "workspace", workspace: main?.workspace ?? project })}
			>
				<Face bust mood={standing.mood} turn={0} />
				{standing.mood === "failed" || unread ? (
					<span className={styles.barMark}>
						<SessionMark status={standing.mood === "failed" ? "failed" : "unread"} />
					</span>
				) : null}
			</a>
			{peeks ? <Bubble peek standing={standing} /> : null}
		</span>
	);
}

/** Whether news `at` is fresh: for a moment after it came in, not what already stood when the page opened. */
function usePeek(at: string | undefined): boolean {
	const [first] = useState(at);
	const [over, setOver] = useState<string>();
	useEffect(() => {
		if (at === undefined || at === first) return;
		const timer = setTimeout(() => setOver(at), PEEK);
		return () => clearTimeout(timer);
	}, [at, first]);
	return at !== undefined && at !== first && at !== over;
}

/** The built-in bar with the bot's face before the account, on a phone after the page's other items: only ☰ stays at its
 * start. Everything else as it was given. */
export function BarView(model: TitleBarViewProps) {
	const { BuiltIn, form, items, account } = model;
	const face = items.find((item) => item.id === FACE_ITEM);
	const ending = items.filter((item) => item !== face && form === "phone" && item.id !== RailOpenItem);
	if (face === undefined && ending.length === 0) return <BuiltIn {...model} />;
	return (
		<BuiltIn
			{...model}
			account={
				<>
					{ending.map((item, at) => (
						<Fragment key={item.id ?? at}>{item.node}</Fragment>
					))}
					{face?.node}
					{account}
				</>
			}
			items={items.filter((item) => item !== face && !ending.includes(item))}
		/>
	);
}
