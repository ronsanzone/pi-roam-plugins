// The open phone, held sideways: 867 points of width for the page, the fold in the middle of the glass. It holds two
// columns, not three. So a view opened beside the chat takes the sidebar's place, which folds to its narrow form and
// comes back once the view is closed; opened again meanwhile, the sidebar lies over the chat instead of squeezing both
// (duo.css). The chat and the view meet at the fold (`--duo-fold`).

/** The open phone's width for the page: past Pi's phone form (48rem), short of a laptop's or an iPad's window. */
export const OPEN = "(width >= 48rem) and (width < 60rem) and (pointer: coarse)";

/** The closed phone, upright or sideways, and half of the open one (duo.css writes it out). */
export const CLOSED = "(width < 40rem)";

const ROOT = "data-duo-open";
const BESIDE = "data-duo-beside";
/** Whether the sidebar was folded here (kept over a reload): only then does it come back by itself. */
const FOLDED = "ronsanzone.duo.folded";

/** Where the fold crosses the page: the middle of the glass, of which iOS keeps a strip at the right for itself. */
function foldAt(): number {
	const glass = Math.max(screen.width, screen.height);
	const strip = glass - innerWidth;
	return Math.round((strip > 0 && strip < 120 ? glass : innerWidth) / 2);
}

/** Follows the panes and the width until the answer is called. */
export function watchColumns(): () => void {
	const root = document.documentElement;
	const open = matchMedia(OPEN);
	const collapse = () => document.querySelector<HTMLElement>("[data-coding-rail-collapse]");
	const wide = () => collapse()?.getAttribute("aria-expanded") === "true";
	// As it was at the last look at the open phone; none after it was closed, when views may have come and gone.
	let was: boolean | undefined;
	const look = () => {
		root.toggleAttribute(ROOT, open.matches);
		if (!open.matches) {
			was = undefined;
			root.removeAttribute(BESIDE);
			return;
		}
		// Between two sessions no area is drawn for a moment: nothing to learn from.
		const area = document.querySelector<HTMLElement>("[data-coding-area]");
		if (area === null && document.querySelector("[data-coding-session]") !== null) return;
		const beside = area?.querySelector('[data-pane-layout] [data-direction="row"] > [data-share]') != null;
		root.toggleAttribute(BESIDE, beside);
		root.style.setProperty("--duo-fold", `${foldAt()}px`);
		const narrow = document.querySelector<HTMLElement>("[data-coding-sidebar][data-collapsed]");
		if (narrow !== null) root.style.setProperty("--duo-rail", `${narrow.offsetWidth}px`);
		if (beside === was) return;
		was = beside;
		if (beside && wide()) {
			sessionStorage.setItem(FOLDED, "");
			collapse()?.click();
		} else if (!beside && sessionStorage.getItem(FOLDED) !== null) {
			sessionStorage.removeItem(FOLDED);
			if (!wide()) collapse()?.click();
		}
	};
	// The sidebar over the chat goes once something in it was chosen or the page beside it was pressed.
	const over = () => root.hasAttribute(BESIDE) && wide();
	const pressed = (event: Event) => {
		if (!over() || !(event.target instanceof Element)) return;
		if (event.target.closest("[data-coding-sidebar], [role=dialog], [role=menu]") === null) collapse()?.click();
	};
	const chosen = (event: Event) => {
		if (!over() || !(event.target instanceof Element)) return;
		// Where the chosen session has no view beside its chat, the sidebar may stand again already.
		if (event.target.closest("[data-coding-sidebar] a[href]") !== null)
			setTimeout(() => over() && collapse()?.click());
	};
	let frame = 0;
	const soon = () => {
		if (frame === 0)
			frame = requestAnimationFrame(() => {
				frame = 0;
				look();
			});
	};
	// Panes come and go as elements; what an answer streams changes text and rows far below, looked at once a frame.
	const changes = new MutationObserver(soon);
	const listen = () => {
		changes.disconnect();
		if (open.matches) changes.observe(document.body, { childList: true, subtree: true });
		soon();
	};
	open.addEventListener("change", listen);
	addEventListener("resize", soon);
	addEventListener("pointerdown", pressed, true);
	addEventListener("click", chosen, true);
	listen();
	return () => {
		cancelAnimationFrame(frame);
		changes.disconnect();
		open.removeEventListener("change", listen);
		removeEventListener("resize", soon);
		removeEventListener("pointerdown", pressed, true);
		removeEventListener("click", chosen, true);
		root.removeAttribute(ROOT);
		root.removeAttribute(BESIDE);
		root.style.removeProperty("--duo-fold");
		root.style.removeProperty("--duo-rail");
	};
}
