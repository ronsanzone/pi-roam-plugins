// The person's look as this browser last saw it, kept in its `localStorage` with the finished colours of both
// appearances and the look's name, and the head script that puts them on the page before its first paint. Without it every load starts in
// Pi's own colours and changes once the preferences answer. A hint only: the live preferences replace it (`look.tsx`).

import { themesPlugin } from "./plugin.ts";
import { DEFAULT_SKIN, SKIN, type Skin } from "./skins.ts";
import type { Papers } from "./themes/papers.ts";
import type { Appearance } from "./themes/theme.ts";
import type { Tokens } from "./tokens.ts";
import { DEFAULT_WIDTH, WIDTH, type Width } from "./widths.ts";

/** Pi's Theme preference: the appearance chosen, or the device's. */
export type Mode = "system" | Appearance;

/** What a person chose, together. */
export type Choice = {
	readonly mode: Mode;
	readonly light: string;
	readonly dark: string;
	readonly papers: Papers;
	readonly tint: boolean;
	readonly skin: Skin;
	readonly width: Width;
};

export type Kept = { readonly choice: Choice; readonly tokens: Readonly<Record<Appearance, Tokens>> };

const KEY = themesPlugin.id("first-paint");

/** On `<html>` while the interface is tinted: `themes.module.css` colours the sidebar then. */
export const TINTED = "data-ronsanzone-themes-tinted";

/** Marks the browser's bar colour the theme sets. */
export const BAR_COLOR = "data-ronsanzone-themes-bar";

export const CANVAS = "--semantic-color-background-canvas";

export function keep(kept: Kept): void {
	try {
		localStorage.setItem(KEY, JSON.stringify(kept));
	} catch {
		// Storage full or refused: the next page starts in Pi's own colours until the preferences answer.
	}
}

/** The choice kept, if any; what it names is checked by its reader. */
export function keptChoice(): Partial<Choice> | undefined {
	try {
		const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
		return (kept as Partial<Kept> | null)?.choice;
	} catch {
		return undefined;
	}
}

/** Runs in every page's head, before anything of the plugin's loads, so it stands alone. */
export const HEAD_SCRIPT = `(() => {
	try {
		const kept = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}));
		if (!kept) return;
		const { mode, tint, skin, width } = kept.choice;
		const dark = mode === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : mode === "dark";
		const root = document.documentElement;
		if (typeof skin === "string" && skin !== ${JSON.stringify(DEFAULT_SKIN)}) root.setAttribute(${JSON.stringify(SKIN)}, skin);
		if (typeof width === "string" && width !== ${JSON.stringify(DEFAULT_WIDTH)}) root.setAttribute(${JSON.stringify(WIDTH)}, width);
		const tokens = kept.tokens[dark ? "dark" : "light"];
		for (const name in tokens) if (name.startsWith("--")) root.style.setProperty(name, tokens[name]);
		if (!tint) return;
		root.setAttribute(${JSON.stringify(TINTED)}, "");
		const bar = document.createElement("meta");
		bar.name = "theme-color";
		bar.content = tokens[${JSON.stringify(CANVAS)}];
		bar.setAttribute(${JSON.stringify(BAR_COLOR)}, "");
		document.head.prepend(bar);
	} catch {}
})();`;
