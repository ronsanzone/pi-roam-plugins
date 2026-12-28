// Zoom as the page changes its shape: a phone that folds, a window made narrow. Wide, zoom is Pi's own, kept with the
// session's panes; narrow, it is ours (full.ts). What is shown stays the same on both sides (Pi keeps it in the address),
// so only whether it is zoomed has to go across.
import { isFull, setFull } from "./full.ts";
import { setZoomed } from "./pane-commands.ts";

/** Pi's own line between a phone and a desktop (`useNarrowViewport`). */
const NARROW = "(width < 48rem)";
const PANES = '[data-coding-app] [data-pane-layout][data-form="split"]';

/** Hands the zoom over until the answer is called. */
export function carryZoom(): () => void {
	const narrow = matchMedia(NARROW);
	let zoomed = false;
	let turn = 0;
	// A resize is told before the media query's change, so the panes still stand as they were.
	const before = () => {
		const panes = document.querySelector(PANES);
		if (panes !== null) zoomed = panes.querySelector("[data-pane-group][data-zoomed]") !== null;
	};
	const change = () => {
		const own = ++turn;
		if (narrow.matches) return setFull(zoomed, true);
		const wanted = isFull();
		const end = performance.now() + 1000;
		// Pi draws the panes before the next frame does, so the page is never seen between the two.
		const hand = () => {
			if (own !== turn) return;
			const panes = document.querySelector(PANES);
			const group = panes?.querySelector<HTMLElement>(
				wanted ? "[data-pane-group][data-focused]" : "[data-pane-group][data-zoomed]",
			);
			if (panes === null || (wanted && group == null)) {
				if (performance.now() < end) requestAnimationFrame(hand);
				return;
			}
			if (group != null) void setZoomed(group, wanted);
			setFull(false, true);
		};
		requestAnimationFrame(hand);
	};
	addEventListener("resize", before);
	narrow.addEventListener("change", change);
	return () => {
		turn++;
		removeEventListener("resize", before);
		narrow.removeEventListener("change", change);
	};
}
