// A still copy of the page, which the studio's frames show in other colours. It holds what the person had on their
// screen, so it lives in this module's memory alone: never in the draft, the storage or a call.

import { Places, placeOf } from "./places.ts";

export type PageCopy = {
	/** The page's root, cloned; each frame shows a clone of its own. */
	readonly root: HTMLElement;
	/** The page's `<html>` as it was, but for its colours: its language, and the look. */
	readonly attributes: readonly (readonly [string, string])[];
	/** Where its scrolled parts stand, by their place among the root's elements. */
	readonly places: Places;
	/** Takes the place of `part`, one of the page's own that was copied: the frames follow what the person reads. */
	readonly follow: (part: Element) => void;
};

/** Marks the studio, whose pane a copy leaves out. */
export const STUDIO = "data-themes-studio";

let last: PageCopy | undefined;

/** Whether something beside the studio still shows a placeholder for what loads (Elanor's `Skeleton`). */
export const isLoading = (): boolean => document.querySelector('#root [class*="skeleton"]') !== null;

export const pageAttributes = (): PageCopy["attributes"] =>
	[...document.documentElement.attributes].flatMap(({ name, value }) => (name === "style" ? [] : [[name, value]]));

/**
 * Copies the page as it is now, without the pane the studio is in. Where nothing is left to show then (a phone, the
 * studio alone or a tab over the chat), the copy taken last, if any.
 */
export function copyPage(): PageCopy | undefined {
	const page = document.getElementById("root");
	if (page === null) return last;
	const root = page.cloneNode(true) as HTMLElement;
	const shown = [...page.querySelectorAll("*")];
	// Paired before anything goes, so an element of the page still finds its own in the copy.
	const copied = [...root.querySelectorAll("*")];
	for (const studio of root.querySelectorAll(`[${STUDIO}]`)) {
		const group = studio.closest<HTMLElement>("[data-pane-group]");
		if (group === null) return last;
		closePane(group);
	}
	if (root.querySelector("[data-pane-group]") === null) return last;
	// A frame in it would load again (a widget's address is good for one load), a sound or a video play.
	for (const element of root.querySelectorAll("iframe, audio, video")) element.removeAttribute("src");
	// Rows Pi leaves out of the layout while they are off screen: a copy's have no height yet, so it couldn't be scrolled.
	for (const row of root.querySelectorAll("[data-seen]")) row.removeAttribute("data-seen");
	const kept = new Map([...root.querySelectorAll("*")].map((element, at) => [element, at]));
	/** The page's elements, each by its copy's place; held weakly, as the copy may outlive them. */
	const index = new WeakMap<Element, number>();
	for (const [at, element] of shown.entries()) {
		const place = kept.get(copied[at]!);
		if (place !== undefined) index.set(element, place);
	}
	const places = new Places();
	const follow = (part: Element) => {
		const at = index.get(part);
		const place = at === undefined ? undefined : placeOf(part, (element) => index.get(element));
		if (at !== undefined && place !== undefined) places.set(at, place);
	};
	for (const part of shown) if (part.scrollTop !== 0) follow(part);
	last = { root, attributes: pageAttributes(), places, follow };
	return last;
}
/** Takes `group` out of its split, its room shared among the panes beside it as Pi does when one closes. */
function closePane(group: HTMLElement): void {
	const cell = group.parentElement;
	const split = cell?.parentElement;
	if (!cell?.hasAttribute("data-share") || !split) {
		group.remove();
		return;
	}
	// The bar between two panes goes with the one that closes.
	const bar = cell.previousElementSibling ?? cell.nextElementSibling;
	if (bar?.hasAttribute("data-share") === false) bar.remove();
	cell.remove();
	const rest = [...split.children].filter((each): each is HTMLElement => each.hasAttribute("data-share"));
	const shares = rest.reduce((sum, each) => sum + Number(each.style.flexGrow), 0);
	for (const each of rest) each.style.flexGrow = String(Number(each.style.flexGrow) / shares);
}
