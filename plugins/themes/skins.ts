// A look: how Pi's parts are shaped (how dense its rows are, how round its corners, which surfaces lie on which), apart
// from its colours, which stay the theme's. So every theme goes with every look. "Original" is Pi as it comes: nothing of
// ours on the page. The others are rules in `skins.module.css`, hung on one attribute of `<html>`. A module of its own
// that imports nothing of the plugin's: the head script's file reads the attribute's name from here.

/** Every look, in the order the settings and Switch Look go through them. */
export const SKINS = ["original", "ledger", "threads", "yohaku"] as const;

export type Skin = (typeof SKINS)[number];

export const DEFAULT_SKIN: Skin = "original";

/** On `<html>`, with the look's name, while one other than Pi's own shows. */
export const SKIN = "data-ronsanzone-themes-skin";

export function isSkin(value: unknown): value is Skin {
	return SKINS.some((skin) => skin === value);
}

/** The look after `skin`, the first after the last. */
export function nextSkin(skin: Skin): Skin {
	return SKINS[(SKINS.indexOf(skin) + 1) % SKINS.length]!;
}

/** Shows the page in `skin`. */
export function wear(skin: Skin): void {
	const root = document.documentElement;
	if (skin === DEFAULT_SKIN) root.removeAttribute(SKIN);
	else root.setAttribute(SKIN, skin);
}
