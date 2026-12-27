// The strip iOS keeps at the glass's right for the clock, the battery and the camera, closed and open sideways. From iOS
// 27.3 on a home screen app is drawn under it and told its width as a safe area; the title bar's buttons stand there
// then, below the clock (duo.css).

const ROOT = "data-duo-strip";
/** More than a rounded corner's inset, less than the strip's 84 points. */
const LEAST = 60;

/** Marks the page while it has the strip, until the answer is called. */
export function watchStrip(): () => void {
	const root = document.documentElement;
	const probe = document.createElement("div");
	probe.style.cssText = "position:fixed;visibility:hidden;padding-right:env(safe-area-inset-right,0px)";
	document.body.append(probe);
	const look = () => root.toggleAttribute(ROOT, Number.parseFloat(getComputedStyle(probe).paddingRight) > LEAST);
	// The inset can come a moment after the width it belongs to.
	const changes = new ResizeObserver(look);
	changes.observe(probe, { box: "border-box" });
	addEventListener("resize", look);
	look();
	return () => {
		changes.disconnect();
		removeEventListener("resize", look);
		probe.remove();
		root.removeAttribute(ROOT);
	};
}
