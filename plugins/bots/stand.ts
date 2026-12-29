// Where the bot stands with news while the sidebar is out of view: in Pi's own line over the message box, between the
// subagents' summary at its start and the lock and the people at its end. It is one of the line's items there, so it
// can't lie over any of them, over a queued message or over the arrow to the chat's end. The summary grows from the
// start, so beside the end it keeps its place as subagents come and go. In a place of the page's own it doesn't move, and
// only what it says keeps clear of the summary (`useBeside`).
import { useLayoutEffect, useState } from "react";
import { roomOf } from "./rules.ts";

export type Stand = {
	readonly element: HTMLElement;
	/** The free width beside it, for what it says (px). */
	readonly room: number;
};

/** Pi's line over the message box of `session`: it has no mark of its own, only what stands in it. */
function lineOf(session: string): HTMLElement | null {
	const at = `[data-coding-session="${CSS.escape(session)}"] [data-main-foot] > :has(> [data-coding-here], > * > [data-subagents-bar])`;
	return [...document.querySelectorAll<HTMLElement>(at)].find((line) => line.checkVisibility()) ?? null;
}

/** Between what the bot says and the summary (px). */
const GAP = 8;

const px = (value: string) => Number.parseFloat(value) || 0;

/** What the line has left for the bot, wherever it stands now. */
function measure(line: HTMLElement, own: HTMLElement) {
	const items = [...line.children].filter((item) => item !== own && item.checkVisibility());
	const gap = px(getComputedStyle(line).columnGap);
	let end = 0;
	let start = { basis: 0, chip: 0 };
	for (const item of items) {
		const style = getComputedStyle(item);
		const chip = item.querySelector<HTMLElement>("[data-subagents-summary]");
		if (chip === null) {
			end += item.getBoundingClientRect().width + px(style.marginInlineStart) + px(style.marginInlineEnd);
			continue;
		}
		// What is cut of its words now counts too.
		const text = chip.querySelector("[data-subagents-count]")?.parentElement ?? chip;
		const cut = Math.max(0, text.scrollWidth - text.clientWidth);
		start = { basis: px(style.flexBasis), chip: chip.getBoundingClientRect().width + cut };
	}
	return roomOf({ line: line.clientWidth, start, end, gaps: gap * items.length });
}

/** The bot's place in `session`'s line while it is `wanted`; `undefined` where there is no line or no room in it. */
export function useStand(session: string | undefined, wanted: string | undefined): Stand | undefined {
	const [stand, setStand] = useState<Stand>();
	useLayoutEffect(() => {
		if (session === undefined || wanted === undefined) return;
		const own = document.createElement("div");
		own.dataset.botStand = "";
		let line: HTMLElement | null = null;
		// Once it had to leave the line it stays away until the next news: it doesn't hop in and out.
		let left = false;
		let frame = 0;
		const look = () => {
			frame = 0;
			const next = lineOf(session);
			if (next !== line) {
				sizes.disconnect();
				line = next;
				left = false;
				if (line === null) own.remove();
				else for (const each of [line, ...line.children]) sizes.observe(each);
			}
			const room = line === null || left ? undefined : measure(line, own);
			if (line === null || room === undefined) {
				left = line !== null;
				own.remove();
				setStand(undefined);
				return;
			}
			if (own.parentElement !== line) line.append(own);
			setStand((now) => (now?.element === own && now.room === room ? now : { element: own, room }));
		};
		const soon = () => {
			if (frame === 0) frame = requestAnimationFrame(look);
		};
		const sizes = new ResizeObserver(soon);
		const parts = new MutationObserver(soon);
		look();
		parts.observe(document.body, { childList: true, subtree: true });
		return () => {
			cancelAnimationFrame(frame);
			sizes.disconnect();
			parts.disconnect();
			own.remove();
			setStand(undefined);
		};
	}, [session, wanted]);
	return stand;
}

/**
 * The width for the `bubble` of a bot in the page's own place, where it would lie on the subagents' summary: what is free
 * beside that. `undefined` where the two don't meet.
 */
export function useBeside(bubble: HTMLElement | null): number | undefined {
	const [beside, setBeside] = useState<number>();
	useLayoutEffect(() => {
		if (bubble === null) return;
		let frame = 0;
		const look = () => {
			frame = 0;
			const chip = [...document.querySelectorAll("[data-subagents-summary]")].find((each) => each.checkVisibility());
			if (chip === undefined) return setBeside(undefined);
			sizes.observe(chip);
			const own = bubble.getBoundingClientRect();
			const at = chip.getBoundingClientRect();
			setBeside(at.top < own.bottom && own.top < at.bottom ? Math.floor(own.right - at.right - GAP) : undefined);
		};
		const soon = () => {
			if (frame === 0) frame = requestAnimationFrame(look);
		};
		const sizes = new ResizeObserver(soon);
		const parts = new MutationObserver(soon);
		look();
		parts.observe(document.body, { childList: true, subtree: true });
		return () => {
			cancelAnimationFrame(frame);
			sizes.disconnect();
			parts.disconnect();
			setBeside(undefined);
		};
	}, [bubble]);
	return beside;
}
