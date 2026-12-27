// The reader's place in a conversation while the phone opens or closes. Pi draws the transcript anew when the page
// crosses its phone form and starts that one at its end, so a reader in the middle was thrown to the end each time. The
// line at the top of the view is remembered as it is scrolled, and after a change of the width put back at the top. The
// transcript itself is asked for the row, the way Pi's own Back asks for it (`data-scroll-wanted`, `data-restoring`).

const SCROLLER = "[data-transcript-scroller]";
const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, pre, tr, blockquote";
/** The rows fade under the bar here: the first line read is below it. */
const EDGE = 24;
/** Closer to the end than this, the reader is at the end, and the transcript stays there by itself. */
const AT_END = 8;
/** How long the page may take to be drawn at its new width, and how long it must then hold still. */
const PATIENCE = 3000;
const STILL = 250;
/** Done to scroll: the person is moving on, so nothing is put back any more. */
const PERSON = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** A line of a transcript: its row, the block in the row, and how far down the block the view's edge cut it (or how far below the edge it began). */
type Place = {
	readonly scroller: HTMLElement;
	readonly path: string;
	readonly row: string;
	readonly block: number;
	readonly into: number;
	readonly below: number;
};

const blocksOf = (row: Element) => {
	const all = [...row.querySelectorAll<HTMLElement>(BLOCKS)];
	return all.length > 0 ? all : [row as HTMLElement];
};
const conversation = () => location.pathname.split("/-/")[0]!;

/** The line at the top of `scroller`; none at its end. */
function read(scroller: HTMLElement): Place | undefined {
	if (scroller.scrollHeight - scroller.clientHeight - Math.abs(scroller.scrollTop) <= AT_END) return undefined;
	const top = scroller.getBoundingClientRect().top + EDGE;
	const row = [...scroller.querySelectorAll<HTMLElement>("[data-row-key][data-scroll-anchor]")].find(
		(each) => each.getBoundingClientRect().bottom > top,
	);
	if (row === undefined) return undefined;
	const blocks = blocksOf(row);
	const at = blocks.findIndex((each) => each.getBoundingClientRect().bottom > top);
	const block = at === -1 ? blocks.length - 1 : at;
	const box = blocks[block]!.getBoundingClientRect();
	const into = box.top < top && box.height > 0 ? Math.min(1, (top - box.top) / box.height) : 0;
	return {
		scroller,
		path: conversation(),
		row: row.dataset.scrollAnchor!,
		block,
		into,
		below: Math.max(0, box.top - top),
	};
}

/** Keeps the place until the answer is called. */
export function keepPlace(): () => void {
	let place: Place | undefined;
	let width = innerWidth;
	let reading = 0;
	let putting: { readonly stop: () => void } | undefined;
	const note = (scroller: HTMLElement) => {
		cancelAnimationFrame(reading);
		reading = requestAnimationFrame(() => {
			if (putting === undefined && innerWidth === width && scroller.isConnected) place = read(scroller);
		});
	};
	const scrolled = (event: Event) => {
		if (event.target instanceof HTMLElement && event.target.matches(SCROLLER)) note(event.target);
	};
	const putBack = (wanted: Place) => {
		const until = performance.now() + PATIENCE;
		let frame = 0;
		let list: HTMLElement | undefined;
		let still = performance.now();
		const stop = () => {
			cancelAnimationFrame(frame);
			for (const kind of PERSON) removeEventListener(kind, stop, true);
			if (list !== undefined) {
				delete list.dataset.scrollWanted;
				delete list.dataset.restoring;
			}
			putting = undefined;
			if (list?.isConnected) note(list);
		};
		const step = () => {
			const now = performance.now();
			if (now > until || conversation() !== wanted.path) return stop();
			frame = requestAnimationFrame(step);
			if (list === undefined || !list.isConnected) {
				list = wanted.scroller.isConnected
					? wanted.scroller
					: ([...document.querySelectorAll<HTMLElement>(SCROLLER)].find((each) => each.checkVisibility()) ??
						undefined);
				if (list === undefined) return;
				list.dataset.restoring = "";
				list.dataset.scrollWanted = wanted.row;
				still = now;
			}
			const row = list.querySelector<HTMLElement>(`[data-row-key][data-scroll-anchor="${CSS.escape(wanted.row)}"]`);
			const block = row === null ? undefined : blocksOf(row)[wanted.block];
			if (block === undefined) return;
			const box = block.getBoundingClientRect();
			const off = box.top + wanted.into * box.height - (list.getBoundingClientRect().top + EDGE + wanted.below);
			const from = list.scrollTop;
			if (Math.abs(off) >= 1) list.scrollTop += off;
			if (Math.abs(list.scrollTop - from) >= 1) still = now;
			else if (now - still > STILL) stop();
		};
		putting = { stop };
		for (const kind of PERSON) addEventListener(kind, stop, { capture: true, once: true, passive: true });
		// Before the next frame is drawn, so the end is never seen where the page is already there.
		step();
	};
	// The width alone: the keyboard changes the height, and there Pi keeps the place itself.
	const resized = () => {
		if (innerWidth === width) return;
		width = innerWidth;
		const wanted = place;
		if (putting !== undefined || wanted === undefined || wanted.path !== conversation()) return;
		putBack(wanted);
	};
	addEventListener("scroll", scrolled, { capture: true, passive: true });
	addEventListener("resize", resized);
	return () => {
		cancelAnimationFrame(reading);
		putting?.stop();
		removeEventListener("scroll", scrolled, { capture: true });
		removeEventListener("resize", resized);
	};
}
