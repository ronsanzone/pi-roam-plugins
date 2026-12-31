// What a bot is at and what it says, from the facts of its chats. Pure: no hooks, no page.
import type { ChildRow, EpochMs, JsonObject, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { EntryRecord, LiveState } from "@earendil-works/pi-roam/v1/web";

export type Mood = "idle" | "working" | "answer" | "failed" | "asleep";

/** A chat of a bot, as far as these rules read it. */
export type Chat = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly touchedAt: EpochMs;
	readonly status: "failed" | "working" | "unread" | "idle";
	readonly row: ChildRow;
};

/** Where a bot stands: its mood, the chat it comes from (`undefined`: none), and how many others work too. */
export type Standing = { readonly mood: Mood; readonly chat: Chat | undefined; readonly others: number };

/** Without anything for this long, a bot sleeps. */
const SLEEPS_AFTER = 12 * 60 * 60_000;
/** A failure older than this is no news. */
const FAILURE_IS_NEWS = 24 * 60 * 60_000;

const newest = (chats: readonly Chat[]): Chat | undefined =>
	chats.reduce<Chat | undefined>((best, each) => (best && best.touchedAt >= each.touchedAt ? best : each), undefined);

/** The chat a person talks to the bot in: the one named as the bot, else its first (ids rise with time). */
export function mainOf(name: string, chats: readonly Chat[]): Chat | undefined {
	const same = (text: string) => text.trim().toLowerCase();
	const [first] = [...chats].sort((a, b) => (a.workspace < b.workspace ? -1 : 1));
	return chats.find((each) => same(each.name) === same(name)) ?? first;
}

/**
 * Where a bot with `chats` stands at `now`. Work under way wins, as it is what the bubble follows; then a failure the
 * person hasn't opened since (`seen`: when they last had a chat open), then an answer they haven't read.
 */
export function standingOf(chats: readonly Chat[], seen: (chat: WorkspaceId) => number, now: number): Standing {
	const working = chats.filter((each) => each.status === "working");
	const speaker = newest(working);
	if (speaker) return { mood: "working", chat: speaker, others: working.length - 1 };
	const failed = newest(
		chats.filter(
			(each) =>
				each.status === "failed" && each.touchedAt > seen(each.workspace) && now - each.touchedAt < FAILURE_IS_NEWS,
		),
	);
	if (failed) return { mood: "failed", chat: failed, others: 0 };
	const unread = newest(chats.filter((each) => each.status === "unread"));
	if (unread) return { mood: "answer", chat: unread, others: 0 };
	const last = newest(chats);
	const asleep = last !== undefined && now - last.touchedAt > SLEEPS_AFTER;
	return { mood: asleep ? "asleep" : "idle", chat: undefined, others: 0 };
}

/** What a tool call was made with, for its card's words. */
export type Step = { readonly name: string; readonly args: JsonObject };

/** What a bot says now: its own words, else the step it is on; `undefined` where it has neither yet. */
export type Saying = { readonly kind: "words"; readonly text: string } | { readonly kind: "step"; readonly step: Step };

type Part = { readonly type: string; readonly text?: string; readonly id?: string; readonly arguments?: JsonObject };
type Message = { readonly role: string; readonly content?: unknown };

const partsOf = (message: Message): readonly Part[] => (Array.isArray(message.content) ? message.content : []);
const textOf = (message: Message): string =>
	partsOf(message)
		.flatMap((part) => (part.type === "text" && part.text ? [part.text] : []))
		.join("\n\n");

/** `text` as a person says it: no Markdown signs, code blocks or line breaks. */
export function plain(text: string): string {
	return text
		.replace(/```[\s\S]*?(```|$)/g, " ")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
		.replace(/\*\*|__|`/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** The sentences of `text`, each line of it its own: a heading or a list item has no full stop. */
const sentencesOf = (text: string): string[] =>
	text
		.replace(/```[\s\S]*?(```|$)/g, "\n")
		.split(/\n+/)
		.flatMap((line) => plain(line).split(/(?<=[.!?…:])\s+/))
		.filter((each) => each !== "");
/** A line this short says little alone: the sentence before it joins it. */
const SHORT = 24;
/** About what two lines of the bubble hold. */
const LINE = 90;

/** The newest whole thought of `text`, still being written while `streaming`. */
export function latestThought(text: string, streaming: boolean): string {
	const sentences = sentencesOf(text);
	// The last sentence may stop anywhere: until its end is in, the one before stands.
	if (streaming && sentences.length > 1 && !/[.!?…:]$/.test(sentences.at(-1)!)) sentences.pop();
	const last = sentences.at(-1) ?? "";
	const before = sentences.at(-2);
	return before !== undefined && last.length < SHORT && before.length + last.length < LINE
		? `${before} ${last}`
		: last;
}

/** How an answer starts: whole sentences of its first paragraph, up to about two lines, at least one. */
export function opening(text: string): string {
	let line = "";
	for (const each of sentencesOf(text.trim().split(/\n\s*\n/)[0]!)) {
		if (line !== "" && line.length + each.length >= LINE) break;
		line = line === "" ? each : `${line} ${each}`;
	}
	return line;
}

/** The newest message of the agent in `entries`, back to the last thing it was told. */
function newestMessage(entries: readonly EntryRecord[]): Message | undefined {
	for (const entry of [...entries].reverse()) {
		for (const message of [...((entry.model ?? []) as readonly Message[])].reverse()) {
			if (message.role === "assistant") return message;
			if (message.role === "user") return undefined;
		}
	}
	return undefined;
}

/** What a bot at work says: the newest thing it wrote; when its newest message has no words, the step it is on. */
export function sayingOf(entries: readonly EntryRecord[], live: LiveState | undefined): Saying | undefined {
	const streaming = live?.generation?.message as Message | undefined;
	const written = streaming === undefined ? "" : latestThought(textOf(streaming), true);
	if (written !== "") return { kind: "words", text: written };
	const message = newestMessage(entries);
	const said = message === undefined ? "" : latestThought(textOf(message), false);
	if (said !== "") return { kind: "words", text: said };
	const nested = live?.nestedTools?.findLast((slot) => slot.status !== "done");
	if (nested) return { kind: "step", step: { name: nested.name, args: nested.arguments } };
	const slot = live?.tools?.findLast((each) => each.status !== "done");
	const call = message && partsOf(message).find((part) => part.id === slot?.callId);
	return slot && call ? { kind: "step", step: { name: slot.name, args: call.arguments ?? {} } } : undefined;
}

/** How the newest answer in `entries` starts. */
export function answerOf(entries: readonly EntryRecord[]): string {
	const message = newestMessage(entries);
	return message === undefined ? "" : opening(textOf(message));
}

/** The bot's own width in the line over the message box (px). */
export const STAND_WIDTH = 44;
/** What the subagents' chip keeps when the bot comes to stand in its line (px): enough to know it by. */
const CHIP = 160;

/**
 * The width left beside the bot in the line over the message box, `undefined` where it can't stand there itself. A long
 * subagents' chip (`start.chip`: as wide as its words) may be cut for the bot, down to `CHIP`, never for what the bot
 * says; its slot gives way no further than `basis`, or the line would break in two.
 */
export function roomOf(line: {
	readonly line: number;
	readonly start: { readonly basis: number; readonly chip: number };
	readonly end: number;
	readonly gaps: number;
}): number | undefined {
	const { basis, chip } = line.start;
	const free = line.line - line.end - line.gaps - STAND_WIDTH;
	if (free < Math.max(basis, Math.min(chip, CHIP))) return undefined;
	return Math.max(0, Math.floor(free - Math.max(basis, chip)));
}

/** What an app can be about, by the words its name has; the first that fits. */
const TOPICS = {
	reminders: /^(reminders?|alerts?|alarms?)$/,
	tasks: /^(to-?do|tasks?|checklist|chores?|errands?)$/,
	shopping: /^(shop|shopping|grocer(y|ies)|buy|wishlist)$/,
	books: /^(read|reading|books?|library)$/,
	games: /^(games?|gaming)$/,
	music: /^(music|songs?|albums?|playlists?|podcasts?)$/,
	watching: /^(consume|watch|watching|watchlist|movies?|films?|shows|series|anime|tv|videos?|media)$/,
	food: /^(food|recipes?|meals?|menu|restaurants?|cooking|dinners?)$/,
	money: /^(money|budgets?|spending|expenses?|finances?|bills?|savings)$/,
	travel: /^(trips?|travel|flights?|holidays?|vacations?|packing)$/,
	exercise: /^(run|runs|running|workouts?|training|gym|fitness|exercises?|habits?)$/,
	dates: /^(calendar|schedule|agenda|planner|birthdays?|events?)$/,
	ideas: /^(ideas?|inspiration)$/,
	plants: /^(plants?|garden|gardening)$/,
	notes: /^(notes?|journal|diary|log)$/,
} as const;
export type Topic = keyof typeof TOPICS;

/** What an app called `name` is about; `undefined` where no word says. */
export function topicOf(name: string): Topic | undefined {
	const words = name
		.toLowerCase()
		.replace(/\bto do\b/g, "to-do")
		.split(/[^\p{L}\p{N}-]+/u);
	return (Object.keys(TOPICS) as Topic[]).find((topic) => words.some((word) => TOPICS[topic].test(word)));
}
