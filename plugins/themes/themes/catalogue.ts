// Every theme the plugin ships, by id and in the order the pickers list them.

import { PAIRS, type Pair } from "./pairs.ts";
import { REX_THEMES } from "./rex.ts";
import type { Appearance, ThemeData } from "./theme.ts";
import { THREADS_DARK, THREADS_LIGHT } from "./threads.ts";
import { WAFFLE_CAT } from "./waffle-cat.ts";

export { PAIRS, type Pair } from "./pairs.ts";
export type { Appearance, ThemeData } from "./theme.ts";

/** The theme of each appearance until a person picks: the pair the owner uses in Rex. */
export const DEFAULT_THEME: Readonly<Record<Appearance, string>> = { light: "glacier-mint", dark: "merino-dark" };

/** Where a theme is listed: the default, the owner's own, or the rest by name. */
export type ThemeGroup = "default" | "yours" | "builtIn";

const GROUPS: readonly ThemeGroup[] = ["default", "yours", "builtIn"];

const YOURS: readonly ThemeData[] = [WAFFLE_CAT, ...PAIRS.flatMap(({ light, dark }) => [light, dark])];

export function groupOf(theme: ThemeData): ThemeGroup {
	if (theme.id === DEFAULT_THEME[theme.appearance]) return "default";
	return YOURS.includes(theme) ? "yours" : "builtIn";
}

/** Every theme, group by group and by name within one. */
export const THEMES: readonly ThemeData[] = [...YOURS, THREADS_DARK, THREADS_LIGHT, ...REX_THEMES].sort(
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

/** What a person can put on: one theme, or both sides of a pair at once. */
export type Wearable = ThemeData | Pair;

export const isPair = (one: Wearable): one is Pair => "light" in one;

/** What `one` puts on the page while `appearance` shows. */
export const sideOf = (one: Wearable, appearance: Appearance): ThemeData => (isPair(one) ? one[appearance] : one);
