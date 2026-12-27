// What the look Yohaku can't do by rules alone, on the page only while it is worn: it says where a conversation paused
// (`pauses.ts`), shows a message's time at a tap where nothing hovers, and marks the sessions that wait for the person's
// answer. It draws nothing itself. It gives Pi's own rows attributes, which `skins.module.css` draws by, and takes every
// one back when the look goes. Pi has no place for a plugin between a conversation's rows, and its session row no mark
// for a question; if an update renames what is read here, these marks are gone and nothing else.

import { RequestInbox } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useState } from "react";
import { messages } from "./messages.ts";
import { pausesOf, type Seen } from "./pauses.ts";

const PAUSE = "data-themes-pause";
const KIND = "data-themes-pause-kind";
const BEGAN = "data-themes-began";
const TAPPED = "data-themes-tapped";
const WAITS = "data-themes-waits";

export function Yohaku() {
	usePauses();
	useTaps();
	useWaiting();
	return null;
}

/** Sets `name` on `element`, or takes it off for `undefined`; writes nothing that is there already. */
function mark(element: Element | null, name: string, value: string | undefined): void {
	if (value === undefined) element?.removeAttribute(name);
	else if (element?.getAttribute(name) !== value) element?.setAttribute(name, value);
}

function unmark(...names: readonly string[]): void {
	for (const name of names)
		for (const element of document.querySelectorAll(`[${name}]`)) element.removeAttribute(name);
}

/** Whether something `selector` finds came or went with `record`. */
function changed({ addedNodes, removedNodes }: MutationRecord, selector: string): boolean {
	return [...addedNodes, ...removedNodes].some(
		(node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector) !== null),
	);
}

// ---- Pauses

const CHAT = "[data-transcript-scroller] [data-selectable]";
const START = '[data-transcript-edge="start"]';
const SAID = "article[data-transcript-user] time[datetime], [data-transcript-answer-foot] time[datetime]";
const PERSON = 'article:is([data-transcript-user="own"], [data-transcript-user="person"])';
/** What a pause can change with: a time said, the chat's edge, a chat. */
const TOLD = `time, [data-transcript-edge], [data-transcript-gap], ${PERSON}, [data-selectable]`;
/** A message on its way has no time yet. It is said now, so its mark comes with it and not a moment later. */
const sentAt = new WeakMap<Element, number>();

/** The rows of earlier looks at the chat. */
const drawn = new WeakSet<Element>();

const dayOf = (at: number) => new Date(at).toDateString();

function seen(row: HTMLElement): Seen | undefined {
	const key = row.dataset.rowKey ?? "";
	if (key === "edge") return { key, edge: row.querySelector(START) === null ? "more" : "start" };
	if (row.querySelector("[data-transcript-gap]") !== null) return { key, edge: "more" };
	const person = row.querySelector(PERSON) !== null;
	const at = Date.parse(row.querySelector(SAID)?.getAttribute("datetime") ?? "");
	if (!Number.isNaN(at)) return { key, at, person };
	// A queued message carries a note instead: it isn't said before its turn.
	if (!person || row.querySelector("[data-transcript-note]") !== null) return undefined;
	const now = sentAt.get(row) ?? Date.now();
	sentAt.set(row, now);
	return { key, at: now, person };
}

function usePauses(): void {
	const { t } = useMessages(messages);
	useLayoutEffect(() => {
		// The day in full, never "yesterday": it still holds while the page stays open, and months further up.
		const inFull = (at: number) =>
			t(new Date(at).getFullYear() === new Date().getFullYear() ? "pauseDay" : "pauseYear", at);
		let on = true;
		const markChat = (chat: Element, settled = false) => {
			if (!on) return;
			const rows = [...chat.querySelectorAll<HTMLElement>(":scope > [data-row-key]")];
			const { pauses, began } = pausesOf(
				rows.flatMap((row) => seen(row) ?? []),
				dayOf,
			);
			let later = false;
			for (const [at, row] of rows.entries()) {
				// On the row above the words it stands over. That one is new where older rows load, so the row the reader is at
				// stays as it is and the browser keeps it in place (`skins.module.css`).
				const next = rows[at + 1];
				const pause = pauses.get(next?.dataset.rowKey ?? "");
				// Both stood here already, and what loaded only now says how long the person was away: once the page has settled.
				const both = next !== undefined && drawn.has(row) && drawn.has(next);
				if (both && !settled && row.hasAttribute(PAUSE) !== (pause !== undefined)) {
					later = true;
					continue;
				}
				mark(row, KIND, pause?.kind);
				mark(row, PAUSE, pause && (pause.kind === "day" ? inFull(pause.at) : t("pauseTime", pause.at)));
			}
			for (const row of rows) drawn.add(row);
			if (later) requestAnimationFrame(() => requestAnimationFrame(() => markChat(chat, true)));
			mark(chat.querySelector(START), BEGAN, began === undefined ? undefined : inFull(began));
		};
		const all = () => {
			for (const chat of document.querySelectorAll(CHAT)) markChat(chat);
		};
		all();
		// Told before the page is painted, so a mark comes with its row. An answer streaming in tells nothing here.
		const changes = new MutationObserver((records) => {
			const told = records.filter((record) => changed(record, TOLD));
			const chats = new Set(told.map(({ target }) => (target as Element).closest(CHAT)));
			if (chats.has(null)) return all();
			for (const chat of chats) if (chat !== null) markChat(chat);
		});
		changes.observe(document.body, { childList: true, subtree: true });
		return () => {
			on = false;
			changes.disconnect();
			unmark(PAUSE, KIND, BEGAN);
		};
	}, [t]);
}

// ---- Times at a tap

function useTaps(): void {
	useEffect(() => {
		const tap = ({ target }: MouseEvent) => {
			if (!(target instanceof Element) || !matchMedia("(hover: none)").matches) return;
			const pressed = target.closest("a, button, input, summary, label, [role=button]") !== null;
			const row = pressed ? null : target.closest(`${CHAT} > [data-row-key]`);
			const shown = row?.hasAttribute(TAPPED) === true || getSelection()?.isCollapsed === false;
			unmark(TAPPED);
			if (!shown && row !== null && row.querySelector(SAID) !== null) mark(row, TAPPED, "");
		};
		document.addEventListener("click", tap);
		return () => {
			document.removeEventListener("click", tap);
			unmark(TAPPED);
		};
	}, []);
}

// ---- Sessions that wait for an answer

const REVISION = ["revision"] as const;
const DESCRIPTION = "aria-description";
const SESSION = "[data-coding-item], [data-coding-pinned-item]";
/** Pi's Inbox gives this many requests at a time. */
const REQUESTS = 100;

/** The sessions that asked the person something and wait, from their own Inbox, which Pi brings to the page anyway. */
function useAsking(): ReadonlySet<string> {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const inbox = hold.kind === "ready" ? hold.held : undefined;
	const revision = inbox?.data.revision;
	const { overlap } = useAction(inbox);
	const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
	useEffect(() => {
		if (inbox === undefined || revision === undefined) return;
		let current = true;
		void overlap(async (ctx) => (await inbox.plain.actionablePage({ limit: REQUESTS }, ctx)).rows).then((read) => {
			if (!current || read.kind !== "done") return;
			setAsking(new Set(read.value.flatMap(({ conversation }) => conversation?.session ?? [])));
		});
		return () => {
			current = false;
		};
	}, [inbox, revision, overlap]);
	return asking;
}

function useWaiting(): void {
	const { t } = useMessages(messages);
	const asking = useAsking();
	useLayoutEffect(() => {
		const words = t("waits");
		const markRows = () => {
			for (const row of document.querySelectorAll(SESSION)) {
				const session = row.getAttribute("data-coding-item") ?? row.getAttribute("data-coding-pinned-item") ?? "";
				if (!asking.has(session)) {
					if (row.hasAttribute(WAITS)) forget(row, words);
					continue;
				}
				mark(row, WAITS, "");
				// In words too. Pi sets and clears the link's own title, for a name cut short, so a resting pointer finds these on the
				// row and on the name, the whole name first. A screen reader reads the link's description, unless Pi has one: a failure's.
				const name = row.querySelector("[data-coding-row-name]");
				const link = row.querySelector("[data-coding-row]");
				mark(row, "title", words);
				mark(name, "title", `${name?.textContent}: ${words}`);
				if (!link?.hasAttribute(DESCRIPTION)) mark(link, DESCRIPTION, words);
			}
		};
		markRows();
		// Rows come and go with folding, the phone's drawer and every new session.
		const changes = new MutationObserver((records) => {
			if (records.some((record) => changed(record, SESSION))) markRows();
		});
		changes.observe(document.body, { childList: true, subtree: true });
		return () => {
			changes.disconnect();
			for (const row of document.querySelectorAll(`[${WAITS}]`)) forget(row, words);
		};
	}, [asking, t]);
}

function forget(row: Element, words: string): void {
	for (const element of [row, row.querySelector("[data-coding-row-name]")]) element?.removeAttribute("title");
	row.querySelector(`[data-coding-row][${DESCRIPTION}="${words}"]`)?.removeAttribute(DESCRIPTION);
	row.removeAttribute(WAITS);
}
