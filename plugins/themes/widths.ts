// Text width: how wide a conversation's column runs on desktop, apart from the theme and the look. "Default" leaves Pi
// and the look as they come: nothing of ours on the page. The others are rules in `skins.module.css`, hung on one
// attribute of `<html>`. A module of its own that imports nothing of the plugin's: the head script's file reads the
// attribute's name from here.

/** Every text width, in the order the settings and Switch Text Width go through them. */
export const WIDTHS = ["narrow", "default", "wide", "full"] as const;

export type Width = (typeof WIDTHS)[number];

export const DEFAULT_WIDTH: Width = "default";

/** On `<html>`, with the width's name, while one other than the default shows. */
export const WIDTH = "data-ronsanzone-themes-width";

export function isWidth(value: unknown): value is Width {
	return WIDTHS.some((width) => width === value);
}

/** The width after `width`, the first after the last. */
export function nextWidth(width: Width): Width {
	return WIDTHS[(WIDTHS.indexOf(width) + 1) % WIDTHS.length]!;
}

/** Sets the page's text width. */
export function setPageWidth(width: Width): void {
	const root = document.documentElement;
	if (width === DEFAULT_WIDTH) root.removeAttribute(WIDTH);
	else root.setAttribute(WIDTH, width);
}
