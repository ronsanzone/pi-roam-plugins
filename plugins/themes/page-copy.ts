// A still copy of the page, which the studio's frames show in other colours. It holds what the person had on their
// screen, so it lives in this module's memory alone: never in the draft, the storage or a call.

export type PageCopy = {
	/** The page's root, cloned; each frame shows a clone of its own. */
	readonly root: HTMLElement;
	/** Where its scrolled parts stood, by their place among the root's elements, as a share of the way down. */
	readonly scrolled: readonly { readonly at: number; readonly share: number }[];
};

/** Marks the studio, whose pane a copy leaves out. */
export const STUDIO = "data-themes-studio";

let last: PageCopy | undefined;

/**
 * Copies the page as it is now, without the pane the studio is in. Where nothing is left to show then (a phone, the
 * studio alone or a tab over the chat), the copy taken last, if any.
 */
export function copyPage(): PageCopy | undefined {
	const page = document.getElementById("root");
	if (page === null) return last;
	const root = page.cloneNode(true) as HTMLElement;
	const scrolled = [...page.querySelectorAll("*")].flatMap((element, at) => {
		const room = element.scrollHeight - element.clientHeight;
		return element.scrollTop > 0 && room > 0 ? [{ at, share: element.scrollTop / room }] : [];
	});
	// Marked before anything goes, so a place among the elements still finds its own.
	const copied = [...root.querySelectorAll<HTMLElement>("*")];
	const kept = scrolled.map(({ at, share }) => ({ element: copied[at]!, share }));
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
	const places = new Map([...root.querySelectorAll("*")].map((element, at) => [element, at]));
	last = {
		root,
		scrolled: kept.flatMap(({ element, share }) => {
			const at = places.get(element);
			return at === undefined ? [] : [{ at, share }];
		}),
	};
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

/** Puts `copy` in `body`, scrolled as the page was; answers what takes it out again. */
export function showCopy(copy: PageCopy, body: HTMLElement): () => void {
	const root = body.ownerDocument.importNode(copy.root, true);
	body.append(root);
	const scroll = (element: Element, share: number) => {
		element.scrollTop = share * (element.scrollHeight - element.clientHeight);
	};
	const elements = root.querySelectorAll("*");
	for (const { at, share } of copy.scrolled) scroll(elements[at]!, share);
	// The frame is lower than the page: a chat read at its end stays there, also where all of it fitted.
	for (const chat of root.querySelectorAll("[data-transcript-scroller][data-follows-end]")) scroll(chat, 1);
	return () => root.remove();
}
