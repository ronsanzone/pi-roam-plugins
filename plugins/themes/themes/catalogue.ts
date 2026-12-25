// Every theme the plugin ships, by id and in the order the pickers list them.

import { REX_THEMES } from "./rex.ts";
import type { Appearance, ThemeData } from "./theme.ts";
import { THREADS_DARK, THREADS_LIGHT } from "./threads.ts";
import { WAFFLE_CAT } from "./waffle-cat.ts";

export type { Appearance, ThemeData } from "./theme.ts";

/** The theme of each appearance until a person picks: the pair the owner uses in Rex. */
export const DEFAULT_THEME: Readonly<Record<Appearance, string>> = { light: "glacier-mint", dark: "merino-dark" };

/** Where a theme is listed: the default, the owner's own, or the rest by name. */
export type ThemeGroup = "default" | "yours" | "builtIn";

const GROUPS: readonly ThemeGroup[] = ["default", "yours", "builtIn"];

export function groupOf(theme: ThemeData): ThemeGroup {
	if (theme.id === DEFAULT_THEME[theme.appearance]) return "default";
	return theme === WAFFLE_CAT ? "yours" : "builtIn";
}

/** Every theme, group by group and by name within one. */
export const THEMES: readonly ThemeData[] = [WAFFLE_CAT, THREADS_DARK, THREADS_LIGHT, ...REX_THEMES].sort(
	(a, b) => GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b)) || a.name.localeCompare(b.name, "en"),
);

const BY_ID = new Map(THEMES.map((theme) => [theme.id, theme]));

export const themesOf: Readonly<Record<Appearance, readonly ThemeData[]>> = {
	light: THEMES.filter((theme) => theme.appearance === "light"),
	dark: THEMES.filter((theme) => theme.appearance === "dark"),
};

/** The theme `id` names; an id no theme has (one dropped since) is a mistake of ours, not a person's. */
export function themeOf(id: string): ThemeData {
	const theme = BY_ID.get(id);
	if (theme === undefined) throw new Error(`themes: no theme "${id}"`);
	return theme;
}
