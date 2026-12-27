// iOS 27.3 forgets the strip once a home screen app was away (its Home Screen, a file picker): it holds a status bar's
// 82 points free at the top as well, gives the page that much less, and rests it below them. Neither a new layout nor a
// reload takes them back; opening or closing the phone does. But the page may scroll up over them: made as tall as the
// glass and held scrolled to its end, it fills the glass again (measured on an iPhone Duo, 27 December 2026).

const ROOT = "data-duo-gap";
const STRIP = "data-duo-strip";
/** A status bar's height, give or take: less is a browser's own bar moving, more is a keyboard. */
const LEAST = 60;
const MOST = 110;

/** Closes the gap whenever it opens, until the answer is called. */
export function closeGap(): () => void {
	const root = document.documentElement;
	const glass = document.createElement("div");
	glass.style.cssText = "position:fixed;visibility:hidden;height:100lvh";
	glass.setAttribute("data-duo-glass", "");
	document.body.append(glass);
	let timers: ReturnType<typeof setTimeout>[] = [];
	const hold = () => {
		if (!root.hasAttribute(ROOT)) return;
		scrollTo({ top: root.scrollHeight, behavior: "instant" });
		// What is fixed starts where the page is scrolled to, not at the glass's top: it is moved up by as much.
		root.style.setProperty("--duo-gap", `${Math.max(0, Math.round(scrollY))}px`);
	};
	const look = () => {
		// The root's client height is the room iOS lays the page out in, also while it says the window is taller.
		const gap = glass.offsetHeight - root.clientHeight;
		const open = root.hasAttribute(STRIP) && gap >= LEAST && gap <= MOST;
		if (open === root.hasAttribute(ROOT)) return hold();
		root.toggleAttribute(ROOT, open);
		if (open) return hold();
		root.style.removeProperty("--duo-gap");
		scrollTo({ top: 0, behavior: "instant" });
	};
	// The sizes settle over about a second after the app is back or the phone was opened.
	const soon = () => {
		for (const timer of timers) clearTimeout(timer);
		timers = [0, 150, 500, 1200].map((ms) => setTimeout(look, ms));
	};
	const strip = new MutationObserver(soon);
	strip.observe(root, { attributes: true, attributeFilter: [STRIP] });
	addEventListener("resize", soon);
	addEventListener("pageshow", soon);
	document.addEventListener("visibilitychange", soon);
	// The page itself never scrolls; a finger that pulls it down is put back once it let go.
	addEventListener("scroll", hold, { passive: true });
	soon();
	return () => {
		for (const timer of timers) clearTimeout(timer);
		strip.disconnect();
		removeEventListener("resize", soon);
		removeEventListener("pageshow", soon);
		document.removeEventListener("visibilitychange", soon);
		removeEventListener("scroll", hold);
		glass.remove();
		root.removeAttribute(ROOT);
		root.style.removeProperty("--duo-gap");
	};
}
