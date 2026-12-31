// Puts a theme's tokens on the page and takes them off again: custom properties on `<html>` itself, which win over
// `/tokens.css` without a style element (the page's CSP allows none), so removing them is all it takes to be back in Pi's
// own look.

import { BAR_COLOR, CANVAS, TINTED } from "./first-paint.ts";
import { SKIN } from "./skins.ts";
import type { ThemeData } from "./themes/theme.ts";
import { mapTheme, PREFIX, SIDEBAR, type Tokens } from "./tokens.ts";
import { WIDTH } from "./widths.ts";

const mapped = { tinted: new WeakMap<ThemeData, Tokens>(), plain: new WeakMap<ThemeData, Tokens>() };

/** The tokens of `theme`, worked out once. */
export function tokensOf(theme: ThemeData, tint: boolean): Tokens {
	const known = tint ? mapped.tinted : mapped.plain;
	let tokens = known.get(theme);
	if (tokens === undefined) {
		tokens = mapTheme(theme, tint).tokens;
		known.set(theme, tokens);
	}
	return tokens;
}

/** Puts `tokens` on `root`, the `<html>` of the page or of a frame, in the place of a theme's before. */
export function dress(root: HTMLElement, tokens: Tokens, tint: boolean): void {
	for (const name of ours(root)) if (!(name in tokens)) root.style.removeProperty(name);
	for (const [name, color] of Object.entries(tokens)) root.style.setProperty(name, color);
	root.toggleAttribute(TINTED, tint);
}

/** Draws the page in `theme`. */
export function paint(theme: ThemeData, tint: boolean): void {
	const tokens = tokensOf(theme, tint);
	dress(document.documentElement, tokens, tint);
	if (tint) paintBar(tokens[CANVAS]!);
	else document.head.querySelector(`meta[${BAR_COLOR}]`)?.remove();
	announce(theme.appearance);
}

/** Takes every colour of ours off the page, and the look: the head script's too. */
export function unpaint(): void {
	const root = document.documentElement;
	for (const name of ours(root)) root.style.removeProperty(name);
	root.removeAttribute(TINTED);
	root.removeAttribute(SKIN);
	root.removeAttribute(WIDTH);
	document.head.querySelector(`meta[${BAR_COLOR}]`)?.remove();
	announce(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

function ours(root: HTMLElement): string[] {
	return [...root.style].filter((name) => name.startsWith(PREFIX) || name === SIDEBAR);
}

/** The browser's own bar takes the first `theme-color` that applies, so ours goes before the chrome's. */
function paintBar(color: string): void {
	const bar = document.head.querySelector<HTMLMetaElement>(`meta[${BAR_COLOR}]`) ?? document.createElement("meta");
	bar.name = "theme-color";
	bar.content = color;
	bar.setAttribute(BAR_COLOR, "");
	if (document.head.querySelector('meta[name="theme-color"]') !== bar) document.head.prepend(bar);
}

/**
 * Terminals read the page's colours when `data-color-scheme` is written on `<html>` (`pi.terminals`, `watchTheme`) and at
 * no other time. Writing the value it has tells them of a change within one appearance; with none (System), it is written
 * and taken back before anything is drawn.
 */
function announce(appearance: "light" | "dark"): void {
	const { dataset } = document.documentElement;
	const chosen = dataset.colorScheme;
	dataset.colorScheme = chosen ?? appearance;
	if (chosen === undefined) delete dataset.colorScheme;
}
