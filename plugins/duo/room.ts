// The room iOS leaves the page on a Duo, read from the page's own height: with the keyboard up `visualViewport` still
// told the old one (iOS 27.3, his phone, 28 December 2026).
//
// - The keyboard makes the page shorter (`interactive-widget=resizes-content`): [data-duo-keyboard].
// - iOS pushes the page up as well then (WebKit bug 332686), and the message box ends far above the keyboard. A page
//   that ends at the keyboard needs no push: it is taken back in a few looks, never while anything scrolls.
// - Once the app was away iOS may keep a status bar's 82 points free above the page. What stands by the clock then
//   stands that much higher in the page (`--duo-up`), so it keeps its place on the glass.

/** More than the free points below the clock, less than any keyboard. */
const KEYBOARD = 150;
/** A status bar's height, give or take. */
const FREE = { least: 60, most: 110 };

let height = Number.POSITIVE_INFINITY;
const heard = new Set<() => void>();
/** The page's height without what a keyboard covers. */
export const roomNow = () => height;
export function followRoom(changed: () => void): () => void {
	heard.add(changed);
	return () => {
		heard.delete(changed);
	};
}

/** Follows the page's height until the answer is called. */
export function watchRoom(): () => void {
	const root = document.documentElement;
	const view = window.visualViewport;
	const measure = (unit: string) => {
		const probe = document.createElement("div");
		probe.style.cssText = `position:fixed;visibility:hidden;height:100${unit}`;
		document.body.append(probe);
		return probe;
	};
	const [now, most] = [measure("dvh"), measure("lvh")];
	let width = 0;
	let tallest = 0;
	let free = 0;
	let timers: ReturnType<typeof setTimeout>[] = [];
	const look = () => {
		const page = now.offsetHeight;
		// Opened or closed: iOS takes the free points back.
		if (innerWidth !== width) tallest = free = 0;
		width = innerWidth;
		tallest = Math.max(tallest, page, most.offsetHeight);
		const missing = tallest - page;
		const keyboard = missing > KEYBOARD;
		// The keyboard takes from what was left: how much is free above the page shows only without it.
		if (!keyboard) free = missing >= FREE.least && missing <= FREE.most ? missing : 0;
		if (keyboard && view && view.pageTop >= 1) scrollTo({ top: 0, behavior: "instant" });
		root.toggleAttribute("data-duo-keyboard", keyboard);
		// A page that is pushed or pulled up lies over the free points.
		root.style.setProperty("--duo-up", `${Math.max(0, free - Math.max(0, view?.pageTop ?? 0))}px`);
		height = Math.min(page, view?.height ?? page);
		for (const changed of heard) changed();
	};
	// The keyboard takes about half a second to come, the way back into the app about one to settle.
	const soon = () => {
		for (const timer of timers) clearTimeout(timer);
		timers = [0, 350, 800, 1400].map((ms) => setTimeout(look, ms));
	};
	const sizes = new ResizeObserver(soon);
	sizes.observe(now);
	sizes.observe(most);
	view?.addEventListener("resize", soon);
	document.addEventListener("focusin", soon);
	return () => {
		for (const timer of timers) clearTimeout(timer);
		sizes.disconnect();
		view?.removeEventListener("resize", soon);
		document.removeEventListener("focusin", soon);
		now.remove();
		most.remove();
		height = Number.POSITIVE_INFINITY;
		root.removeAttribute("data-duo-keyboard");
		root.style.removeProperty("--duo-up");
	};
}
