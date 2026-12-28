// A pane goes to its new place instead of jumping there: the browser keeps a picture of the page before, and moves the
// pane's parts (its tabs, their icons, its body) from their old places to the new ones (panes.css).

export type Move = "in" | "out" | "split";

const root = document.documentElement;
let last = 0;

/** Does `change`, `group` travelling; at once for a person who asked for less motion. */
export async function travel(group: HTMLElement, move: Move, change: () => Promise<void>): Promise<void> {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.startViewTransition === undefined)
		return change();
	const own = ++last;
	for (const each of document.querySelectorAll("[data-panes-moving]")) each.removeAttribute("data-panes-moving");
	root.setAttribute("data-panes-move", move);
	root.setAttribute("data-panes-words", group.querySelector("[data-transcript-scroller]") ? "chat" : "");
	group.setAttribute("data-panes-moving", "");
	const moving = document.startViewTransition(async () => {
		await change();
		// A split draws the pane anew.
		const now = document.querySelector(`[data-pane-group="${CSS.escape(group.dataset.paneGroup!)}"]`);
		now?.setAttribute("data-panes-moving", "");
	});
	// A second press while the first still moves ends the first at its goal.
	await moving.finished.catch(() => {});
	if (own !== last) return;
	root.removeAttribute("data-panes-move");
	for (const each of document.querySelectorAll("[data-panes-moving]")) each.removeAttribute("data-panes-moving");
}
