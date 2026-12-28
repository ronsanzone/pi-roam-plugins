// iOS 27.3 makes the page as short as the room above the keyboard and pushes it up as well (WebKit bug 332686): the
// message box ends far above the keyboard, with nothing below it. Where the box shows without the push, the push is
// taken back: a few looks after the keyboard came, never while anything scrolls.

/** Follows the keyboard until the answer is called. */
export function undoPush(): () => void {
	const view = window.visualViewport;
	if (!view) return () => {};
	let timers: ReturnType<typeof setTimeout>[] = [];
	const look = () => {
		const field = document.activeElement;
		if (view.pageTop < 1 || !field?.matches("input, textarea, [contenteditable]")) return;
		const box = (field.closest("[data-composer]") ?? field).getBoundingClientRect();
		// Where the box ends on the glass once the page stands at its top.
		if (box.bottom + view.pageTop - view.offsetTop > view.height) return;
		scrollTo({ top: 0, behavior: "instant" });
	};
	// The keyboard takes about half a second to come.
	const soon = () => {
		for (const timer of timers) clearTimeout(timer);
		timers = [50, 350, 800].map((ms) => setTimeout(look, ms));
	};
	view.addEventListener("resize", soon);
	document.addEventListener("focusin", soon);
	return () => {
		for (const timer of timers) clearTimeout(timer);
		view.removeEventListener("resize", soon);
		document.removeEventListener("focusin", soon);
	};
}
