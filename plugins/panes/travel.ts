// A pane goes to its new place instead of jumping there: the browser keeps a picture of the page before, and moves the
// pane's parts (its tabs, their icons, its body) from their old places to the new ones (panes.css).

export type Move = "in" | "out" | "split";

const root = document.documentElement;
let last = 0;

/** What a press lands on that is made while the browser moves its picture over the page: the page's root, for all of it. */
let moving: ViewTransition | undefined;

/**
 * Passes such a press on to what stands there by now, until the answer is called: the movement ends at its goal, and the
 * press counts. Without this it is lost, and one who is quick presses in vain.
 */
export function passPresses(): () => void {
	let early = false;
	const down = ({ target }: PointerEvent) => {
		early = moving !== undefined && target === root;
		if (early) moving?.skipTransition();
	};
	const click = (event: MouseEvent) => {
		if (!early || !event.isTrusted) return;
		early = false;
		const at = document.elementFromPoint(event.clientX, event.clientY);
		if (at === null || at === root || (event.target !== root && event.target === at)) return;
		at.closest<HTMLElement>("button, a[href], input, textarea, [contenteditable], [tabindex]")?.focus({
			preventScroll: true,
		});
		at.dispatchEvent(
			new MouseEvent("click", {
				bubbles: true,
				cancelable: true,
				clientX: event.clientX,
				clientY: event.clientY,
				detail: 1,
				view: window,
			}),
		);
	};
	document.addEventListener("pointerdown", down, true);
	document.addEventListener("click", click, true);
	return () => {
		document.removeEventListener("pointerdown", down, true);
		document.removeEventListener("click", click, true);
	};
}

/** Does `change`, `group` travelling; at once for a person who asked for less motion. */
export async function travel(group: HTMLElement, move: Move, change: () => Promise<void>): Promise<void> {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.startViewTransition === undefined)
		return change();
	const own = ++last;
	for (const each of document.querySelectorAll("[data-panes-moving]")) each.removeAttribute("data-panes-moving");
	root.setAttribute("data-panes-move", move);
	root.setAttribute("data-panes-words", group.querySelector("[data-transcript-scroller]") ? "chat" : "");
	group.setAttribute("data-panes-moving", "");
	const movement = document.startViewTransition(async () => {
		await change();
		// A split draws the pane anew.
		const now = document.querySelector(`[data-pane-group="${CSS.escape(group.dataset.paneGroup!)}"]`);
		now?.setAttribute("data-panes-moving", "");
	});
	// A second press while the first still moves ends the first at its goal.
	moving = movement;
	await movement.finished.catch(() => {});
	if (own !== last) return;
	moving = undefined;
	root.removeAttribute("data-panes-move");
	for (const each of document.querySelectorAll("[data-panes-moving]")) each.removeAttribute("data-panes-moving");
}
