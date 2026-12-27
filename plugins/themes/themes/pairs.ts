// The pairs: a light and a dark theme put on together, most of them the owner's for a season. Each side is a theme like any
// other too. A pair's `name` is the only place its name stands; the ids are what people's choices are kept by, so they
// stay when a name changes. The first pair is listed first: a new season goes on top.

import type { Appearance, ThemeData } from "./theme.ts";
import { THREADS_DARK, THREADS_LIGHT } from "./threads.ts";
import { WAFFLE_CAT } from "./waffle-cat.ts";

export type Pair = {
	readonly id: string;
	readonly name: string;
	/** What the plugin's texts say of it (`messages.ts`): when it is worn, and what it comes from. */
	readonly season?: "winterSeason" | "fallSeason";
	readonly means: "yukiAkariMeans" | "yamaBudoMeans" | "threadsMeans";
} & Readonly<Record<Appearance, ThemeData>>;

type Colors = Omit<ThemeData, "id" | "name" | "appearance">;

function pair(about: Omit<Pair, Appearance>, light: Colors, dark: Colors): Pair {
	const { id, name } = about;
	return {
		...about,
		light: { ...light, id: `${id}-light`, name: `${name} Light`, appearance: "light" },
		dark: { ...dark, id: `${id}-dark`, name: `${name} Dark`, appearance: "dark" },
	};
}

export const YUKI_AKARI = pair(
	{ id: "yuki-akari", name: "Yuki-akari", season: "winterSeason", means: "yukiAkariMeans" },
	{
		background: "#e8ecea",
		foreground: "#262128",
		cursor: "#c34200",
		cursorText: "#ffffff",
		selection: "#afd8e2",
		selectionText: "#262128",
		ansi: "#262128 #6a0029 #005b4b #5d4800 #0d4d71 #6d2961 #005256 #9cbebb #635c66 #7d1a38 #1e6c5b #6e5919 #235e83 #7f3a72 #1c6367 #f3f0e4",
		roles: {
			sidebar: "#dae1df",
			raised: "#f3f5f4",
			strokeSubtle: "#a0bebf",
			secondary: "#4f4751",
			tertiary: "#635c66",
			accent: "#004f6a",
			accentSolid: "#464a6e",
			accentOnSolid: "#fbfaf6",
			danger: "#6a0029",
			dangerSolid: "#6a0029",
			warning: "#5d4800",
			warningSolid: "#5d4800",
			success: "#005c4c",
			successSolid: "#005c4c",
			info: "#36427d",
			infoSolid: "#36427d",
		},
	},
	{
		background: "#211e25",
		foreground: "#ece5d5",
		cursor: "#f27351",
		cursorText: "#1a0f1c",
		selection: "#2c5663",
		selectionText: "#ece5d5",
		ansi: "#242030 #ff8bb9 #96e7c8 #f1df88 #a2c4f6 #e7b0e9 #a1d5dc #cebfb3 #ab9892 #ffadcb #aafbdb #fff0a6 #bcd7ff #fbc3fd #b4e9f0 #f0e7d6",
		roles: {
			sidebar: "#19171c",
			raised: "#312d40",
			strokeSubtle: "#423d47",
			secondary: "#cebfb3",
			tertiary: "#ab9892",
			accent: "#8ed3e2",
			accentSolid: "#aeb4ea",
			accentOnSolid: "#1b1c2e",
			danger: "#ff8bb9",
			dangerSolid: "#ff8bb9",
			warning: "#f1df88",
			warningSolid: "#f1df88",
			success: "#96e7c8",
			successSolid: "#96e7c8",
			info: "#84c3ef",
			infoSolid: "#84c3ef",
		},
	},
);

/** The dark side is OldJobobo's Waffle Cat (THIRD-PARTY.md) with other links and another selection. */
const YAMA_BUDO = pair(
	{ id: "yama-budo", name: "Yama-budo", season: "fallSeason", means: "yamaBudoMeans" },
	{
		background: "#f1efe7",
		foreground: "#361d23",
		cursor: "#9d5d1e",
		cursorText: "#fef9f7",
		selection: "#e2cde4",
		selectionText: "#361d23",
		ansi: "#361d23 #710027 #075d52 #53570a #2e4b83 #752a59 #005559 #ccb8bb #755b60 #851b36 #236e63 #646821 #3e5c96 #883b6a #1d666a #f9f4f2",
		roles: {
			sidebar: "#e4e1d7",
			raised: "#f8f7f1",
			strokeSubtle: "#c9bbb8",
			secondary: "#5f454a",
			tertiary: "#755b60",
			accent: "#6b2d73",
			accentSolid: "#9d5d1e",
			accentOnSolid: "#fef9f7",
			danger: "#710027",
			dangerSolid: "#710027",
			warning: "#53570a",
			warningSolid: "#675a03",
			success: "#075d52",
			successSolid: "#075d52",
			info: "#204b7f",
			infoSolid: "#204b7f",
		},
	},
	{ ...WAFFLE_CAT, selection: "#5a4163", roles: { ...WAFFLE_CAT.roles, accent: "#d6a9de" } },
);

const THREADS: Pair = {
	id: "threads",
	name: "Threads",
	means: "threadsMeans",
	light: THREADS_LIGHT,
	dark: THREADS_DARK,
};

export const PAIRS: readonly Pair[] = [YUKI_AKARI, YAMA_BUDO, THREADS];
