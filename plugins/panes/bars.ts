// The bars leave while the reader is away from a chat's end, or down in a view, and come back at its end or its top
// (panes.css: [data-panes-reading]). On every phone, and for the message box on the open iPhone Duo too.
//
// They never move under a finger: whether they stay or go is asked once a scroll has come to rest, no finger down. And
// no word moves with them: the chat reaches under the row of tabs and the message box, which lie over it, and keeps
// room for both at its ends (`--panes-row`, `--panes-dock`), so its height is the same with and without them.

const root = document.documentElement;
const NARROW = "(width < 48rem)";
const DUO_OPEN = "data-duo-open";
const CHAT = "[data-transcript-scroller]";
const SHOWN = "[data-coding-strip-body]:not([hidden])";
const FIELD = "[data-composer-field] :is([contenteditable], textarea)";

/** Without a scroll event or a touch for so long, a scroll is at rest: longer than between two quick flicks. */
const REST = 300;
/** Within so many points of its end or top the reader is there. */
const THERE = 6;
/** Down a view by more than the row of tabs is high. */
const DOWN = 48;

export const MOVE: KeyframeAnimationOptions = { duration: 320, easing: "cubic-bezier(0.2, 0, 0, 1)" };

/** The chat's scroller, or a view's that fills most of it: one the bars go by. */
function sourceOf(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof HTMLElement)) return null;
	if (target.matches(CHAT)) return target;
	// What holds the chat is no view, should it ever scroll.
	const view = matchMedia(NARROW).matches && target.querySelector(CHAT) === null ? target.closest(SHOWN) : null;
	return view !== null && target.clientHeight > view.clientHeight / 2 ? target : null;
}

/** How far the reader is from where the bars are at home. Safari before 27 may count a chat from its end. */
function away(source: HTMLElement): number {
	if (!source.matches(CHAT)) return source.scrollTop;
	return source.dataset.reversed === undefined
		? source.scrollHeight - source.clientHeight - source.scrollTop
		: -source.scrollTop;
}

/** With the caret or words in it the message box stays. */
const writing = () =>
	document.activeElement?.closest("[data-composer]") != null ||
	root.hasAttribute("data-duo-keyboard") ||
	document.querySelector(`:has(> [data-transcript]) [data-composer]:not([data-empty])`) !== null;

let gone: ResizeObserver | undefined;
let source: HTMLElement | undefined;

/** Lets the bars go for the reader of `from`, or brings them back. */
function setReading(from: HTMLElement | undefined): void {
	if ((from !== undefined) === root.hasAttribute("data-panes-reading")) return;
	const view = document.querySelector<HTMLElement>(`${SHOWN}:not([data-coding-strip-body="transcript"])`);
	const inner = from ?? source;
	const top = () => (inner?.isConnected ? inner.getBoundingClientRect().top - inner.scrollTop : 0);
	const before = top();
	root.toggleAttribute("data-panes-reading", from !== undefined);
	source = from;
	gone?.disconnect();
	if (from !== undefined) {
		// Another pane or another session: its scroller has no size any more.
		gone = new ResizeObserver(() => {
			if (from.clientHeight === 0) setReading(undefined);
		});
		gone.observe(from);
	}
	// A view stands below the row of tabs, not under it: it moves up and down with the row.
	const by = before - top();
	if (view !== null && by !== 0 && !matchMedia("(prefers-reduced-motion: reduce)").matches)
		view.animate({ translate: [`0 ${by}px`, "0 0"] }, MOVE);
}

export const isReading = () => root.hasAttribute("data-panes-reading");

/** Shows the message box and puts the caret in it, in the press that asked: iOS brings its keyboard only then. */
export function write(): void {
	setReading(undefined);
	document.querySelector<HTMLElement>(FIELD)?.focus({ preventScroll: true });
}

/** Follows the reader until the answer is called. */
export function watchBars(): () => void {
	const narrow = matchMedia(NARROW);
	let fingers = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let last: HTMLElement | undefined;
	/** Scrollers the reader moved: a place put back, or a message brought into view, takes no bars away. */
	const theirs = new WeakSet<HTMLElement>();

	const rest = () => {
		clearTimeout(timer);
		if (last === undefined || fingers > 0) return;
		const at = last;
		last = undefined;
		if (!at.isConnected || !root.hasAttribute("data-panes-bars")) return;
		const reading = root.hasAttribute("data-panes-reading");
		const far = at.matches(CHAT) ? at.clientHeight / 2 : DOWN;
		if (reading ? away(at) <= THERE : away(at) <= far || writing()) {
			if (reading) setReading(undefined);
		} else setReading(at);
	};
	const soon = () => {
		clearTimeout(timer);
		timer = setTimeout(rest, REST);
	};
	const scrolled = (event: Event) => {
		const at = sourceOf(event.target);
		if (at === null || !theirs.has(at)) return;
		last = at;
		soon();
	};
	const ended = (event: Event) => {
		if (event.target === last) soon();
	};
	const taken = (event: Event) => {
		for (let at = event.target instanceof Element ? event.target : null; at !== null; at = at.parentElement)
			if (at instanceof HTMLElement && at.scrollHeight > at.clientHeight) theirs.add(at);
	};
	const touched = (event: TouchEvent) => {
		fingers = event.touches.length;
		clearTimeout(timer);
		if (event.type === "touchstart") taken(event);
		else if (fingers === 0) soon();
	};
	const focused = () => {
		if (writing()) setReading(undefined);
	};

	// The room the chat keeps for the message box over it.
	let dock: HTMLElement | null = null;
	const sizes = new ResizeObserver(([box]) => {
		if (box !== undefined && box.contentRect.height > 0)
			dock?.parentElement?.style.setProperty("--panes-dock", `${dock.offsetHeight}px`);
	});
	const find = () => {
		if (dock?.isConnected) return;
		sizes.disconnect();
		dock = document.querySelector("[data-transcript] ~ :has([data-main-foot])");
		if (dock !== null) sizes.observe(dock);
	};
	// Where the bars may leave at all.
	const look = () => {
		const on = narrow.matches || root.hasAttribute(DUO_OPEN);
		if (root.hasAttribute("data-panes-bars") !== on) root.toggleAttribute("data-panes-bars", on);
		if (!on) setReading(undefined);
		find();
	};
	let frame = 0;
	const drawn = new MutationObserver(() => {
		if (frame === 0)
			frame = requestAnimationFrame(() => {
				frame = 0;
				find();
			});
	});
	drawn.observe(document.body, { childList: true, subtree: true });
	const poses = new MutationObserver(look);
	poses.observe(root, { attributes: true, attributeFilter: [DUO_OPEN, "data-duo-keyboard"] });
	narrow.addEventListener("change", look);
	look();

	const quiet = { capture: true, passive: true } as const;
	const touches = ["touchstart", "touchend", "touchcancel"] as const;
	document.addEventListener("scroll", scrolled, quiet);
	document.addEventListener("scrollend", ended, quiet);
	document.addEventListener("wheel", taken, quiet);
	for (const type of touches) document.addEventListener(type, touched, quiet);
	document.addEventListener("focusin", focused);
	return () => {
		clearTimeout(timer);
		cancelAnimationFrame(frame);
		drawn.disconnect();
		poses.disconnect();
		sizes.disconnect();
		narrow.removeEventListener("change", look);
		document.removeEventListener("scroll", scrolled, quiet);
		document.removeEventListener("scrollend", ended, quiet);
		document.removeEventListener("wheel", taken, quiet);
		for (const type of touches) document.removeEventListener(type, touched, quiet);
		document.removeEventListener("focusin", focused);
		setReading(undefined);
		root.removeAttribute("data-panes-bars");
	};
}
