// Pi's pages allow no inline styles, and @pierre/diffs colors code with them: `style="…"` in its HTML, and <style>
// elements. Stylesheets a script makes are allowed. build.mjs swaps this in at the three places the library does it.

/** One rule per distinct style: some twenty colors, and the spans of its grid. */
const shared = new CSSStyleSheet();
const numbers = new Map<string, number>();

/** The attribute that stands for an inline style. */
export function styleNumber(css: string): string {
	let n = numbers.get(css);
	if (n === undefined) {
		n = numbers.size;
		numbers.set(css, n);
		shared.insertRule(`[data-s="${n}"]{${css}}`, shared.cssRules.length);
	}
	return String(n);
}

/** Stands in for a <style> element: takes text, may be moved and removed, and styles the shadow root it is in. */
export function sheetNode(): HTMLElement {
	const node = document.createElement("template");
	const sheet = new CSSStyleSheet();
	let root: ShadowRoot | undefined;
	let text = "";
	const leave = () => {
		if (root) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
		root = undefined;
	};
	const settle = () => {
		const now = node.getRootNode();
		if (now === root) return;
		leave();
		if (!(now instanceof ShadowRoot)) return;
		root = now;
		root.adoptedStyleSheets = [...root.adoptedStyleSheets.filter((s) => s !== shared), shared, sheet];
	};
	Object.defineProperty(node, "textContent", {
		get: () => text,
		set(css: string) {
			text = css;
			sheet.replaceSync(css);
			// It is put in place right after its text is set, or right before.
			settle();
			queueMicrotask(settle);
		},
	});
	const remove = node.remove.bind(node);
	node.remove = () => {
		remove();
		leave();
	};
	return node;
}
