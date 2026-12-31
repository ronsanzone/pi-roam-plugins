// What is scrolled in a pane stays where it is as panes come and go. Two things of Pi's move it, a chat most of all:
//
// - Its layout moves a pane's element to another parent as one pane becomes two, or two one, and a browser forgets how
//   far something is scrolled that is moved. The chat then stood at the oldest message drawn, and read on from there.
//   Pi's list puts that right only in a browser without scroll anchoring, and not while it scrolls.
// - Closing a view steps back in the history, and Back puts each scroller where it was as its page was left: here, where
//   the chat was as the view opened, whatever was read since.
//
// A third moves it with no pane at all, in Safari before 27 alone: Pi makes room for a message that comes in below as
// high as it is laid out first, and a long one then folds, which pushed the reader back by what it lost; and as a run
// starts, it takes the row that came with it for the reader's own scroll.
//
// So each place is noted as it is scrolled, and put back before the browser paints. Where Pi keeps it itself, nothing is
// left to do. A Back to another address is the person's, and Pi's.

import { watchCaret } from "./kept-caret.ts";

/** Pi's element of one pane, which its layout moves. */
const PANE = "[data-pane-element]";
const ROW = "[data-row-key][data-scroll-anchor]";
const CHAT = "[data-transcript-scroller]";
/** Pi's button to the end, there while the reader is away from it. */
const AWAY = "[data-transcript-to-end][data-shown]";
/** A browser that keeps the row in sight itself as others come: Pi's list leaves it to that one. */
const ANCHORS = CSS.supports("overflow-anchor", "auto");
/** An answer can be screens long: one goes by the line one reads in it. */
const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, pre, tr";
/** Rows noted, should the first be drawn anew. */
const ROWS = 3;
const AT_END = 4;
/** Chrome measures the rows out of sight anew only once they come near: so long a place is seen to, in frames. */
const FRAMES = 12;
/** The person goes on themselves: nothing is put back any more. */
const PERSON = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** `block`: the first one in sight in the row; `top`: how far below the top edge, or, cut by it, the share of it above. */
type Row = { readonly anchor: string; readonly block: number; readonly top: number };
/** `rows`: the first ones in sight, which hold as the rows around them wrap anew. */
type Place = { readonly top: number; readonly left: number; readonly end: boolean; readonly rows: readonly Row[] };

const blocksOf = (row: Element): readonly Element[] => {
	const all = [...row.querySelectorAll(BLOCKS)];
	return all.length > 0 ? all : [row];
};

/** Safari before 27 may count a chat from its end. */
const reversed = (scroller: HTMLElement) => scroller.dataset.reversed !== undefined;
const endOf = (scroller: HTMLElement) => (reversed(scroller) ? 0 : scroller.scrollHeight - scroller.clientHeight);

function read(scroller: HTMLElement): Place {
	const { scrollTop: top, scrollLeft: left } = scroller;
	const end = scroller.dataset.followsEnd !== undefined && endOf(scroller) - top <= AT_END;
	const all = scroller.querySelectorAll<HTMLElement>(ROW);
	const edge = scroller.getBoundingClientRect().top;
	let low = 0;
	for (let high = all.length; low < high; ) {
		const middle = (low + high) >> 1;
		if (all[middle]!.getBoundingClientRect().bottom <= edge) low = middle + 1;
		else high = middle;
	}
	const rows: Row[] = [];
	for (let at = low; at < all.length && rows.length < ROWS; at++) {
		const row = all[at]!;
		// Pi's mark at the top stays first whatever loads below it: no place to stand by.
		if (row.dataset.rowKey === "edge") continue;
		const blocks = blocksOf(row);
		const block = Math.max(
			0,
			blocks.findIndex((each) => each.getBoundingClientRect().bottom > edge),
		);
		const box = blocks[block]!.getBoundingClientRect();
		const below = box.top - edge;
		rows.push({ anchor: row.dataset.scrollAnchor!, block, top: below < 0 ? below / box.height : below });
	}
	return { top, left, end, rows };
}

function putBack(scroller: HTMLElement, place: Place): void {
	let to = place.end ? endOf(scroller) : place.top;
	if (!place.end)
		for (const { anchor, block, top } of place.rows) {
			const row = scroller.querySelector(`${ROW}[data-scroll-anchor="${CSS.escape(anchor)}"]`);
			const at = row === null ? undefined : blocksOf(row)[block];
			if (at === undefined) continue;
			const box = at.getBoundingClientRect();
			const wanted = top < 0 ? top * box.height : top;
			to = scroller.scrollTop + box.top - scroller.getBoundingClientRect().top - wanted;
			break;
		}
	if (Math.abs(scroller.scrollTop - to) >= 1) scroller.scrollTop = to;
	if (scroller.scrollLeft !== place.left) scroller.scrollLeft = place.left;
}

/** Whether `added` came at the end of a chat's rows, `rows`, whose reader is further up, and Pi isn't taking them anywhere. */
function cameBelow(rows: Node, added: NodeList): boolean {
	const chat = rows.parentElement;
	if (chat === null || !chat.matches(CHAT) || ![...added].includes(rows.lastChild!)) return false;
	const { restoring, scrollWanted } = chat.dataset;
	return restoring === undefined && scrollWanted === undefined && chat.parentElement?.querySelector(AWAY) != null;
}

/** Puts a scroller at a place and sees to it there; set while the places are kept. */
let stayAt: ((scroller: HTMLElement, place: Place) => void) | undefined;

/**
 * For a split that leads another view through the pane of the chat in `group` (pane-commands.ts): Pi draws the chat
 * anew then, at its end. Notes where it stands; the answer waits for the new one and puts it there.
 */
export function holdChat(group: Element): () => Promise<void> {
	const chat = group.querySelector<HTMLElement>(CHAT);
	const pane = chat?.closest<HTMLElement>("[data-pane-body]")?.dataset.pane;
	const place = chat === null ? undefined : read(chat);
	return async () => {
		if (chat === null || chat.isConnected || pane === undefined || place === undefined || place.end) return;
		const drawn = () =>
			document.querySelector<HTMLElement>(`[data-pane-body][data-pane="${CSS.escape(pane)}"] ${CHAT}:has(${ROW})`);
		for (const until = performance.now() + 600; drawn() === null && performance.now() < until; )
			await new Promise((done) => setTimeout(done, 4));
		const now = drawn();
		if (now === null) return;
		// A chat drawn anew has its newest rows only. Asked for one as Pi's Back asks, Pi draws that too.
		const anchor = place.rows[0]?.anchor;
		if (anchor !== undefined) {
			now.dataset.restoring = "";
			now.dataset.scrollWanted = anchor;
			await new Promise((done) => setTimeout(done));
			delete now.dataset.scrollWanted;
		}
		stayAt?.(now, place);
	};
}

/** Keeps the places until the answer is called. */
export function keepPlaces(): () => void {
	const places = new Map<HTMLElement, Place>();
	/** On the way back to an entry with this very address: Pi drops one that says the same twice, as a view closes. */
	let staying = false;
	let person = 0;
	const acted = () => {
		person++;
	};
	/** Places being seen to, and what the person had done by then: until they go on, no scroll but ours counts. */
	const held = new Map<HTMLElement, number>();
	const note = ({ target }: Event) => {
		if (!(target instanceof HTMLElement) || target.closest(PANE) === null) return;
		if (held.get(target) !== person) places.set(target, read(target));
	};
	const stepping = ({ navigationType, destination }: NavigateEvent) => {
		staying = navigationType === "traverse" && destination.url === location.href;
	};
	const keep = (scroller: HTMLElement, place: Place) => {
		putBack(scroller, place);
		// Its end Pi follows itself, also as an answer grows.
		if (place.end) return;
		const since = person;
		held.set(scroller, since);
		let left = FRAMES;
		const again = () => {
			if (person === since && scroller.isConnected) {
				putBack(scroller, place);
				if (--left > 0) return requestAnimationFrame(again);
			}
			held.delete(scroller);
		};
		requestAnimationFrame(again);
	};
	/** Pi puts `scroller` back to an older place: it is told to wait, as Pi's Back tells it, and stays. */
	const stay = (scroller: HTMLElement, place: Place) => {
		scroller.dataset.restoring = "";
		keep(scroller, place);
		requestAnimationFrame(() => delete scroller.dataset.restoring);
	};
	/**
	 * A pane was zoomed or is no more. A chat that was behind is shown again: were anything pressed meanwhile, as the way
	 * back is, Pi takes it for read to its end and puts it there. And one that got wider or narrower wraps anew.
	 */
	const zoomed = (layout: Element) => {
		const shown = layout.querySelector("[data-pane-group][data-zoomed]") ?? layout;
		for (const [scroller, place] of places) {
			if (place.end || !scroller.matches(CHAT) || !shown.contains(scroller)) continue;
			// Pi's list is told to wait, as its Back tells it, until it has seen its new size and done what it does then.
			// Nothing is measured before that: the page would be laid out twice.
			scroller.dataset.restoring = "";
			const laidOut = new ResizeObserver(() => {
				laidOut.disconnect();
				keep(scroller, place);
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						delete scroller.dataset.restoring;
					}),
				);
			});
			laidOut.observe(scroller);
		}
	};
	stayAt = stay;
	const caret = watchCaret();
	const changes = new MutationObserver((records) => {
		const moved: Node[] = [];
		const back = new Set<Node>();
		const layouts = new Set<Element>();
		for (const { attributeName, target, addedNodes } of records)
			if (attributeName === "data-zoomed") layouts.add((target as Element).closest("[data-pane-layout]")!);
			else if (attributeName === "data-restoring") back.add(target);
			// Pi turns a chat to count from its other end as a run starts or stops (`cameBelow`).
			else if (attributeName !== null) moved.push(target);
			else if (!ANCHORS && cameBelow(target, addedNodes)) moved.push(target.parentElement!);
			else for (const node of addedNodes) if (node instanceof Element && node.matches(PANE)) moved.push(node);
		for (const layout of layouts) zoomed(layout);
		const stays = staying && [...back].some((each) => (each as HTMLElement).dataset.restoring !== undefined);
		if (moved.length === 0 && !stays) return;
		if (stays) staying = false;
		for (const [scroller, place] of places)
			if (!scroller.isConnected) places.delete(scroller);
			else if (stays && back.has(scroller)) stay(scroller, place);
			else if (moved.some((each) => each.contains(scroller))) keep(scroller, place);
		caret.putBack(moved);
	});
	changes.observe(document.body, {
		childList: true,
		subtree: true,
		attributeFilter: ["data-restoring", "data-reversed", "data-zoomed"],
	});
	document.addEventListener("scroll", note, { capture: true, passive: true });
	for (const kind of PERSON) document.addEventListener(kind, acted, { capture: true, passive: true });
	navigation.addEventListener("navigate", stepping);
	return () => {
		stayAt = undefined;
		changes.disconnect();
		caret.stop();
		document.removeEventListener("scroll", note, { capture: true });
		for (const kind of PERSON) document.removeEventListener(kind, acted, { capture: true });
		navigation.removeEventListener("navigate", stepping);
	};
}
