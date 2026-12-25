// iMessage, through this Mac's Messages, signed in as the bot: the owner texts it, and it texts back.
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sessionOf } from "@earendil-works/pi-roam/v1";
import { ImsgError, imsg } from "./imsg.ts";
import type { Line } from "./lines-store.ts";
import { type Incoming, type Provider, wordsOf } from "./provider.ts";

/** A message as `imsg` gives it; only what is used here. */
export type Texted = {
	readonly id: number;
	readonly guid: string;
	readonly sender?: string;
	readonly is_from_me: boolean;
	readonly is_group?: boolean;
	readonly text?: string;
	readonly created_at: string;
	readonly attachments?: readonly { readonly original_path?: string; readonly missing?: boolean }[];
};
type Page = { readonly messages: readonly Texted[]; readonly next_rowid: number; readonly has_more: boolean };

/** `imsg` handed it over and can't tell what came of it: sent again it might come twice. */
const MAYBE_SENT = -32001;
const PAGES = 20;
const TEXT_MAX = 6_000;

/** A phone number or an email address as both sides write it. */
export function handleOf(typed: string): string {
	const text = typed.trim().toLowerCase();
	return text.includes("@") ? text : `${text.startsWith("+") ? "+" : ""}${text.replace(/\D/g, "")}`;
}

const database = () => process.env.RONSANZONE_REACH_MESSAGES || join(homedir(), "Library/Messages/chat.db");

/**
 * Whether message `guid` came as an iMessage: Apple vouches for its sender, while anyone can put any number on an SMS.
 * `imsg` doesn't say, and newer chats' names don't either.
 */
export function isImessage(guid: string): boolean {
	const messages = new DatabaseSync(database(), { readOnly: true });
	try {
		return messages.prepare("SELECT service FROM message WHERE guid = ?").get(guid)?.service === "iMessage";
	} finally {
		messages.close();
	}
}

/** A text of the owner's own, one to one, since the line was set up: nobody else's reaches a session. */
export function isTheirs(message: Texted, { channel, since }: Pick<Line, "channel" | "since">): boolean {
	return (
		!message.is_from_me &&
		message.is_group !== true &&
		channel.from.includes(handleOf(message.sender ?? "")) &&
		Date.parse(message.created_at) >= since - 5_000
	);
}

function wordsIn({ text = "", attachments = [] }: Texted): string {
	const files = attachments.flatMap(({ original_path: path, missing }) =>
		path === undefined || missing === true ? [] : [`(Attached: ${path})`],
	);
	// Messages puts this in the text where a picture is.
	return [text.replaceAll("\uFFFC", "").trim(), ...files].filter((part) => part !== "").join("\n");
}

/** The newest message there is: what came before the line isn't read. */
async function newest(): Promise<number> {
	const { chats } = await imsg<{ chats: readonly { id: number }[] }>("chats.list", { limit: 1 });
	const chat = chats[0];
	if (chat === undefined) return 0;
	const { messages } = await imsg<Page>("messages.history", { chat_id: chat.id, limit: 1 });
	return messages[0]?.id ?? 0;
}

export const texts: Provider = {
	every: 2_000,
	send: async ({ title, text }, line) => {
		const to = line?.channel.from[0];
		if (to === undefined) return { outcome: "nowhere" };
		const whole = title === "" ? text : `${title}\n${text}`;
		const said = whole.length > TEXT_MAX ? `${whole.slice(0, TEXT_MAX)}…\n(The rest is in Roam.)` : whole;
		try {
			await imsg("send", { to, text: said, service: "imessage" });
			return { outcome: "sent" };
		} catch (error) {
			if (error instanceof ImsgError && error.code === MAYBE_SENT) return { outcome: "sent" };
			return { outcome: "again", problem: wordsOf(error) };
		}
	},
	receive: async (line) => {
		let cursor = line.cursor ?? (await newest());
		const messages: Incoming[] = [];
		for (let page = 0; page < PAGES; page++) {
			const got = await imsg<Page>("messages.after", { since_rowid: cursor, limit: 100, attachments: true });
			for (const each of got.messages) {
				const text = wordsIn(each);
				if (isTheirs(each, line) && text !== "" && isImessage(each.guid))
					messages.push({ id: each.guid, session: sessionOf(line.workspace), text });
			}
			cursor = got.next_rowid;
			if (!got.has_more) break;
		}
		return { messages, cursor };
	},
};
