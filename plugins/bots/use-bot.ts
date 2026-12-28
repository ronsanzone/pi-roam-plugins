// A bot as the page follows it: its chats from its project's rows, where it stands, and what it says.
import {
	bool,
	type ChildRow,
	type Context,
	type EpochMs,
	MyMarks,
	num,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	AgentConversation,
	ROOT_MAIN,
	type SessionSummary,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	type ConversationView,
	type LiveState,
	plugin,
	slotOf,
	useHeld,
	useHost,
	useMessages,
	useMessageText,
	usePageSlot,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import type { RowPresence } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { ToolCards } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BotMark } from "./contract.ts";
import { messages } from "./messages.ts";
import { answerOf, type Chat, mainOf, type Standing, sayingOf, standingOf } from "./rules.ts";

/** The maker of the plugin's names on the page. */
export const botsWeb = plugin("ronsanzone.bots");

const NO_READ = [] as const;
const VIEW = ["view"] as const;
/** How long a line stays before the next takes its place. */
const PACE = 4_000;

/** When the person last had each chat open on this device: a failure they looked at is no news. */
const Seen = botsWeb.pageSlot<number>("seen", { initial: 0, stored: { version: 1, schema: num() } });
/** Whether a bot's chats show below it. */
const Open = botsWeb.pageSlot<boolean>("open", { initial: false, stored: { version: 1, schema: bool() } });

export const useOpen = (bot: WorkspaceId) => usePageSlot(Open, bot);

/** Whether the person shows `row` as a bot. */
export const isBot = (row: { readonly presence: RowPresence }): boolean =>
	row.presence.kind === "present" && row.presence.marks[BotMark.name] === true;

/** The chats among a project's `children` the reader is in. */
export const chatsOf = (children: readonly ChildRow[]): readonly Chat[] =>
	children.flatMap((row) =>
		row.kind === SessionWorkspace.name && row.presence.kind === "present"
			? [
					{
						workspace: row.workspace,
						name: row.name,
						touchedAt: row.presence.touchedAt,
						status: markOf(row.presence),
						row,
					},
				]
			: [],
	);

export type Bot = {
	readonly chats: readonly Chat[];
	readonly main: Chat | undefined;
	readonly standing: Standing;
	readonly unread: boolean;
	readonly lastAt: EpochMs | undefined;
};

/** The bot called `name` with its project's `children`. */
export function useBot(name: string, children: readonly ChildRow[]): Bot {
	const host = useHost();
	const chats = chatsOf(children);
	// The newest failure's own slot, so looking at it settles the face at once.
	const failed = chats.filter((each) => each.status === "failed").sort((a, b) => b.touchedAt - a.touchedAt)[0];
	usePageSlot(Seen, failed?.workspace ?? "none");
	const standing = standingOf(chats, (chat) => slotOf(host, Seen, chat).read(), Date.now());
	return {
		chats,
		main: mainOf(name, chats),
		standing,
		unread: chats.some((each) => each.status === "unread"),
		lastAt: chats.length === 0 ? undefined : (Math.max(...chats.map((each) => each.touchedAt)) as EpochMs),
	};
}

/** Notes that the person has `chat` open. */
export function useSeen(chat: Chat | undefined, open: boolean): void {
	const [seen, see] = usePageSlot(Seen, chat?.workspace ?? "none");
	const at = chat?.touchedAt ?? 0;
	useEffect(() => {
		if (open && chat !== undefined && at > seen) see(at);
	}, [open, chat, at, seen, see]);
}

/** The workspace whose bots the page shows, as the sidebar or a chat's title last had it: a page knows none by itself. */
let rootSeen: WorkspaceId | undefined;
const heard = new Set<() => void>();
const followRoot = (changed: () => void) => {
	heard.add(changed);
	return () => {
		heard.delete(changed);
	};
};
export const useRootSeen = () => useSyncExternalStore(followRoot, () => rootSeen);
export function useNoteRoot(root: WorkspaceId | undefined): void {
	useEffect(() => {
		if (root === undefined || root === rootSeen) return;
		rootSeen = root;
		for (const changed of heard) changed();
	}, [root]);
}

/** Keeps the call that sets the person's mark within reach of the rail's menu item, which has no hooks of its own. */
let marking: ((project: WorkspaceId, bot: boolean, ctx: Context) => Promise<unknown>) | undefined;
export const markBot = (project: WorkspaceId, bot: boolean, ctx: Context) => marking?.(project, bot, ctx);
export function useMarking(): void {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held.plain : undefined;
	useEffect(() => {
		if (marks === undefined) return;
		const mine: typeof marking = (project, value, ctx) =>
			marks.set({ workspace: project, row: project, mark: BotMark.name, value }, ctx);
		marking = mine;
		return () => {
			if (marking === mine) marking = undefined;
		};
	}, [marks]);
}

/**
 * What a bot says in `chat`, which `standing` picked: at work the newest thing it wrote or the step it is on, then how
 * its answer starts, or that it stopped. The chat's feed is the one its screen follows, held only while this shows.
 */
export function useLine(chat: Chat, mood: Standing["mood"]): string {
	const { t } = useMessages(messages);
	const say = useMessageText();
	const cards = useRegistry(ToolCards);
	const { presence } = chat.row;
	// Cast: the things layer checks a session's summary against its kind's in use, `SessionSummary`.
	const summary = presence.kind === "present" ? (presence.summary as SessionSummary | null) : null;
	const conversation = summary?.main ?? ROOT_MAIN;
	const session = sessionOf(chat.workspace);
	const hold = useHeld(AgentConversation, mood === "failed" ? undefined : { session, conversation }, VIEW);
	if (mood === "failed") return t("stopped");
	// Cast: Durable's own view, which the session's worker checks as it is sent; `null` for no such conversation.
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null | undefined) : undefined;
	if (!view) return "";
	if (mood !== "working") return answerOf(view.entries);
	const saying = sayingOf(view.entries, view.docs["pi.live"] as LiveState | undefined);
	if (saying === undefined) return "";
	if (saying.kind === "words") return saying.text;
	const { name, args } = saying.step;
	const card = cards?.get(name)?.value.card;
	const call = { name, args: { kind: "object", value: args }, status: "running", session } as const;
	const label = card?.running?.(call) ?? card?.describe?.(call);
	// A command or a script is no way to talk: what it said before stands meanwhile.
	return label === undefined || label.kind === "command" || label.kind === "script" ? "" : say(label.verb);
}

/** `line`, each kept for at least `PACE` so fast steps don't flicker; an empty line leaves the last one standing. */
export function usePaced(line: string): string {
	const [shown, setShown] = useState(line);
	const since = useRef(Date.now());
	useEffect(() => {
		if (line === "" || line === shown) return;
		const wait = shown === "" ? 0 : Math.max(0, since.current + PACE - Date.now());
		const timer = setTimeout(() => {
			since.current = Date.now();
			setShown(line);
		}, wait);
		return () => clearTimeout(timer);
	}, [line, shown]);
	return shown;
}
