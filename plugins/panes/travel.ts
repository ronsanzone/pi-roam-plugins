// A pane goes to its new place instead of jumping there: the browser keeps a picture of the page before, and moves the
// pane's parts (its tabs, their icons, its body) from their old places to the new ones (panes.css).

const CONTROL = "button, a[href], input, textarea, [contenteditable], [tabindex]";

/** What moves now: `end` ends it at its goal, `changed` is done once the change it shows is in the page. */
export type Movement = {
	readonly end: (pressed?: boolean) => void;
	readonly changed: Promise<unknown>;
	/** Over the page while it moves. Ended by a press, it stays for the click: the browser clicks only what stays there. */
	readonly shield?: Element;
};

const root = document.documentElement;
let turn = 0;

/**
 * What a press lands on meanwhile: the page's root, for all of the picture the browser moves over it, or the zoom's shield.
 */
let moving: Movement | undefined;
export function setMoving(movement: Movement | undefined, instead?: Movement): void {
	if (movement === undefined && moving !== instead) return;
	if (movement !== undefined) moving?.end();
	moving = movement;
}

/** Ends what moves, at its goal. */
export const endMoving = () => moving?.end();

/**
 * Passes such a press on to what it was made on, or what stands there by now, until the answer is called: the movement ends at its goal, and the
 * press counts. Without this it is lost, and one who is quick presses in vain.
 */
export function passPresses(): () => void {
	let early: Movement | undefined;
	/** The control one saw there, itself on its way: it was aimed at. */
	let seen: Element | undefined;
	const down = ({ clientX, clientY, target }: PointerEvent) => {
		early = moving !== undefined && target === (moving.shield ?? root) ? moving : undefined;
		const under =
			early?.shield && document.elementsFromPoint(clientX, clientY).find((each) => each !== early?.shield);
		seen = under?.closest(CONTROL) ?? undefined;
		early?.end(true);
	};
	const up = () => {
		const shield = early?.shield;
		// After the click, which comes with it.
		if (shield !== undefined) setTimeout(() => shield.remove());
	};
	const click = (event: MouseEvent) => {
		if (early === undefined || !event.isTrusted) return;
		const { changed, shield } = early;
		early = undefined;
		shield?.remove();
		const { clientX, clientY, target } = event;
		void changed.then(() => {
			const at = seen?.checkVisibility({ opacityProperty: true })
				? seen
				: document.elementFromPoint(clientX, clientY);
			if (at === null || at === root || (target !== root && target === at)) return;
			at.closest<HTMLElement>(CONTROL)?.focus({
				preventScroll: true,
			});
			at.dispatchEvent(
				new MouseEvent("click", { bubbles: true, cancelable: true, clientX, clientY, detail: 1, view: window }),
			);
		});
	};
	document.addEventListener("pointerdown", down, true);
	document.addEventListener("pointerup", up, true);
	document.addEventListener("pointercancel", up, true);
	document.addEventListener("click", click, true);
	return () => {
		document.removeEventListener("pointerdown", down, true);
		document.removeEventListener("pointerup", up, true);
		document.removeEventListener("pointercancel", up, true);
		document.removeEventListener("click", click, true);
	};
}

export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Does `change`, a split, `group` travelling; at once for a person who asked for less motion. */
export async function travel(group: HTMLElement, change: () => Promise<void>): Promise<void> {
	if (still() || document.startViewTransition === undefined) return change();
	for (const each of document.querySelectorAll("[data-panes-moving]")) each.removeAttribute("data-panes-moving");
	root.setAttribute("data-panes-move", "");
	root.setAttribute("data-panes-words", group.querySelector("[data-transcript-scroller]") ? "chat" : "");
	group.setAttribute("data-panes-moving", "");
	const movement = document.startViewTransition(async () => {
		await change();
		// A split draws the pane anew.
		const now = document.querySelector(`[data-pane-group="${CSS.escape(group.dataset.paneGroup!)}"]`);
		now?.setAttribute("data-panes-moving", "");
	});
	const own: Movement = {
		end: () => movement.skipTransition(),
		changed: movement.updateCallbackDone.catch(() => {}),
	};
	setMoving(own);
	const last = ++turn;
	await movement.finished.catch(() => {});
	setMoving(undefined, own);
	if (last !== turn) return;
	root.removeAttribute("data-panes-move");
	for (const each of document.querySelectorAll("[data-panes-moving]")) each.removeAttribute("data-panes-moving");
}
