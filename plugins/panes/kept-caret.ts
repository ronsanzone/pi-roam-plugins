// One goes on writing where one was as panes come and go. As one pane becomes two, or two one, Pi takes a pane out of the
// page and puts it back (kept-places.ts). A browser takes the focus from what leaves the page, and drops what was
// selected: an agent opened a view, and the rest of a word went nowhere. Both come back in the same turn of the page, so
// no key falls between.
//
// Only a focus lost that way comes back: not one the person gave up, nor one that is somewhere else by now.

type Selected = {
	readonly anchor: Node;
	readonly anchorAt: number;
	readonly focus: Node;
	readonly focusAt: number;
};

const EDITABLE = '[contenteditable]:not([contenteditable="false"])';
/** CodeMirror's text: the message box, a document. */
const EDITOR = ".cm-content";

/** A pane's frame, which Pi focuses where nothing in the pane has the focus. */
const FRAME = "[data-pane-body]";
const lengthOf = (node: Node) => (node instanceof CharacterData ? node.length : node.childNodes.length);

/** `putBack`: after `moved` were put back into the page, before the turn ends. */
export function watchCaret(): { readonly putBack: (moved: readonly Node[]) => void; readonly stop: () => void } {
	let focused: HTMLElement | undefined;
	/** What had it before, for the rest of this turn: Pi may have focused the frame in between. */
	let before: HTMLElement | undefined;
	let selected: Selected | undefined;
	const came = ({ target }: FocusEvent) => {
		before = focused;
		setTimeout(() => {
			before = undefined;
		});
		focused = target instanceof HTMLElement ? target : undefined;
	};
	const went = ({ target }: FocusEvent) => {
		// Given up, or lost with its pane, which is back by the end of this turn? The window going away takes no focus.
		setTimeout(() => {
			if (focused === target && document.activeElement !== target) focused = undefined;
		});
	};
	const chosen = () => {
		const now = getSelection();
		selected =
			now === null || now.anchorNode === null || now.focusNode === null
				? undefined
				: { anchor: now.anchorNode, anchorAt: now.anchorOffset, focus: now.focusNode, focusAt: now.focusOffset };
	};
	const putBack = (moved: readonly Node[]) => {
		const within = (node: Node) => node.isConnected && moved.some((each) => each.contains(node));
		const now = document.activeElement;
		const field = [before, focused].find((each) => each !== undefined && each !== now && within(each));
		const nowhere = now === null || now === document.body;
		if (!nowhere && !(field !== undefined && now.matches(FRAME) && now.contains(field))) return;
		if (selected !== undefined && within(selected.anchor) && within(selected.focus)) {
			const { anchor, anchorAt, focus, focusAt } = selected;
			const at = anchor instanceof Element ? anchor : anchor.parentElement;
			const editable = at?.closest(EDITABLE) ?? undefined;
			// To select in a field is to focus it. Pi's editor knows its own caret, and sets it as it gets the focus.
			if (
				(editable === undefined || (editable === field && !editable.matches(EDITOR))) &&
				anchorAt <= lengthOf(anchor) &&
				focusAt <= lengthOf(focus)
			)
				getSelection()?.setBaseAndExtent(anchor, anchorAt, focus, focusAt);
		}
		field?.focus({ preventScroll: true });
	};
	document.addEventListener("focusin", came);
	document.addEventListener("focusout", went);
	document.addEventListener("selectionchange", chosen);
	return {
		putBack,
		stop: () => {
			document.removeEventListener("focusin", came);
			document.removeEventListener("focusout", went);
			document.removeEventListener("selectionchange", chosen);
		},
	};
}
