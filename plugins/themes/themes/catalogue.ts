// Every theme the plugin ships: the pairs, and Waffle Cat, which is dark alone.

import { PAIRS, type Pair, YUKI_AKARI } from "./pairs.ts";
import type { Appearance, ThemeData } from "./theme.ts";
import { WAFFLE_CAT } from "./waffle-cat.ts";

export { PAIRS, type Pair } from "./pairs.ts";
export type { Appearance, ThemeData } from "./theme.ts";

/** What a person can put on: one theme, or both sides of a pair at once. */
export type Wearable = ThemeData | Pair;

export const isPair = (one: Wearable): one is Pair => "light" in one;

/** What `one` puts on the page while `appearance` shows. */
export const sideOf = (one: Wearable, appearance: Appearance): ThemeData => (isPair(one) ? one[appearance] : one);

/** All there is, in the order it is listed. */
export const WEARABLES: readonly Wearable[] = [...PAIRS, WAFFLE_CAT];

/** What a person wears until they pick, and in the place of a theme no longer here. */
export const DEFAULT_PAIR: Pair = YUKI_AKARI;

export const THEMES: readonly ThemeData[] = WEARABLES.flatMap((one) => (isPair(one) ? [one.light, one.dark] : [one]));

const BY_ID = new Map(THEMES.map((theme) => [theme.id, theme]));

export const themesOf: Readonly<Record<Appearance, readonly ThemeData[]>> = {
	light: THEMES.filter((theme) => theme.appearance === "light"),
	dark: THEMES.filter((theme) => theme.appearance === "dark"),
};

/** The theme `id` names; an id no theme has is a mistake of ours, not a person's. */
export function themeOf(id: string): ThemeData {
	const theme = BY_ID.get(id);
	if (theme === undefined) throw new Error(`themes: no theme "${id}"`);
	return theme;
}

/** What `id` names, itself or by one of its sides; `undefined` for one no longer here. */
export const wearableOf = (id: string): Wearable | undefined =>
	WEARABLES.find((one) => one.id === id || (isPair(one) && (one.light.id === id || one.dark.id === id)));
