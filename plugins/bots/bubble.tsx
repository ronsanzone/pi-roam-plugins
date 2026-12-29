// The bubble: what a bot says, under its face. A press opens the chat it speaks from.
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState } from "react";
import styles from "./bots.module.css";
import { messages } from "./messages.ts";
import type { Standing } from "./rules.ts";
import { useLine, usePaced } from "./use-bot.ts";

/** Taller than this (px), a line has wrapped: one line is 16 px, 18 px on a phone. */
const ONE_LINE = 24;

type Speaking = { readonly chat: NonNullable<Standing["chat"]>; readonly mood: Standing["mood"] };

type Place = {
	readonly peek?: boolean;
	/** The most it may be wide, on one line (px). */
	readonly beside?: number | undefined;
	/** There is no room to say it: it takes its place unseen. */
	readonly hidden?: boolean;
	readonly place?: (element: HTMLElement | null) => void;
};

export function Bubble({ standing, ...place }: Place & { readonly standing: Standing }) {
	const { mood, chat } = standing;
	if (chat === undefined) return null;
	// Another chat, or another mood, starts its own line: it never waits for the pace of the one before.
	return <Line chat={chat} key={`${chat.workspace}:${mood}`} mood={mood} {...place} />;
}

function Line({ chat, mood, peek = false, beside, hidden = false, place }: Speaking & Place) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const line = usePaced(useLine(chat, mood));
	const text = line === "" && mood === "working" ? t("thinking") : line;
	// As tall as its line, but never shorter again while the bot works: the list below moves once at most.
	const [tall, setTall] = useState(false);
	const words = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		const { current } = words;
		if (text !== "" && current !== null && current.getClientRects().length > 0 && current.offsetHeight > ONE_LINE)
			setTall(true);
	}, [text]);
	// An answer still on its way: no empty bubble.
	if (text === "") return null;
	return (
		<a
			className={styles.bubble}
			data-bot-bubble={mood}
			data-tall={tall && mood === "working" ? "" : undefined}
			data-peek={peek ? "" : undefined}
			data-beside={beside === undefined ? undefined : ""}
			href={links.href({ kind: "workspace", workspace: chat.workspace })}
			ref={place}
			style={beside === undefined ? undefined : { maxInlineSize: beside, visibility: hidden ? "hidden" : undefined }}
		>
			<span className={styles.line} key={text} ref={words}>
				{text}
			</span>
		</a>
	);
}
