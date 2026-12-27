// The colours a theme brings, one by one: their names, and reading or changing one in a theme. A theme keeps its terminal
// colours in one text and its interface colours under `roles`; here each is a name of its own.

import type { ThemeData, ThemeRoles } from "./themes/theme.ts";

const ANSI = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

const BASE = ["background", "foreground", "cursor", "cursorText", "selection", "selectionText"] as const;

export type ColorName = (typeof BASE)[number] | keyof ThemeRoles | `ansi${(typeof ANSI)[number]}`;

export type ColorGroup = "surfaces" | "text" | "accents" | "statuses" | "terminal" | "cardOnly";

/** Every colour of a theme, as the studio lists them. */
export const COLOR_GROUPS: Readonly<Record<ColorGroup, readonly ColorName[]>> = {
	surfaces: ["background", "sidebar", "raised", "strokeSubtle"],
	text: ["foreground", "secondary", "tertiary"],
	accents: ["accent", "accentSolid", "accentOnSolid"],
	statuses: ["danger", "dangerSolid", "success", "successSolid", "warning", "warningSolid", "info", "infoSolid"],
	terminal: ["ansi1", "ansi2", "ansi3", "ansi4", "ansi5", "ansi6", "ansi10", "ansi12", "ansi13", "ansi14"],
	// Pi's page has no place for these: they show on the theme's card alone.
	cardOnly: [
		"cursor",
		"cursorText",
		"selection",
		"selectionText",
		"ansi0",
		"ansi7",
		"ansi8",
		"ansi9",
		"ansi11",
		"ansi15",
	],
};

export const COLOR_NAMES: readonly ColorName[] = Object.values(COLOR_GROUPS).flat();

/** Whether Pi's page draws nothing with `name` in `theme`: a light page's menus take the sidebar's colour. */
export const isUnused = (name: ColorName, { appearance }: ThemeData): boolean =>
	COLOR_GROUPS.cardOnly.includes(name) || (name === "raised" && appearance === "light");

const ansiAt = (name: ColorName): number | undefined =>
	name.startsWith("ansi") ? Number(name.slice("ansi".length)) : undefined;

export function colorOf(theme: ThemeData, name: ColorName): string {
	const at = ansiAt(name);
	if (at !== undefined) return theme.ansi.split(" ")[at]!;
	return name in theme.roles ? theme.roles[name as keyof ThemeRoles] : theme[name as (typeof BASE)[number]];
}

export function withColor(theme: ThemeData, name: ColorName, color: string): ThemeData {
	const at = ansiAt(name);
	if (at !== undefined) return { ...theme, ansi: theme.ansi.split(" ").with(at, color).join(" ") };
	return name in theme.roles ? { ...theme, roles: { ...theme.roles, [name]: color } } : { ...theme, [name]: color };
}
