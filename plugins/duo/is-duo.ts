/**
 * Whether this is an iPhone Duo. iOS names no model, but `screen` is the closed display's in every pose, 466 by 678
 * (measured on iOS 27.2 and 27.3): far squarer than any other iPhone, whose long side is over twice the short one.
 * An iPad says it is a Mac. Everything the plugin does waits for this, so other screens stay Pi's own.
 */
export function isDuo(): boolean {
	const [short, long] = [screen.width, screen.height].sort((a, b) => a - b) as [number, number];
	return /iPhone/.test(navigator.userAgent) && long / short < 1.7;
}

/** How much wider the open display is than the closed one, held sideways: 951 points to 466. */
const WIDER = 951 / 466;

/** Where the fold crosses the page of the open phone: the middle of the glass, of which iOS may keep the right end. */
export function foldAt(): number {
	return Math.round((Math.min(screen.width, screen.height) * WIDER) / 2);
}
