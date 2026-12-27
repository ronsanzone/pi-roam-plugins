// Waffle Cat by John Stuart Brown (OldJobobo), MIT (THIRD-PARTY.md). The palette is his; the interface colours are the owner's Zed theme's where it has
// one. What the files disagree on or leave out, and what was chosen, is in README.md, "Waffle Cat".

import type { ThemeData } from "./theme.ts";

export const WAFFLE_CAT: ThemeData = {
	id: "waffle-cat",
	name: "Waffle Cat",
	appearance: "dark",
	background: "#292025",
	foreground: "#fff4d8",
	cursor: "#fffaf0",
	cursorText: "#292025",
	selection: "#6b5650",
	selectionText: "#fff4d8",
	ansi: "#292025 #cf7358 #9fad68 #c8964b #c87d2a #c98c97 #9eb8b2 #fff4d8 #a58c82 #e58a70 #b9c97f #e4c56d #df9850 #ddb0b8 #c2d5d0 #fffaf0",
	roles: {
		// The theme picker's Neovim `dark_bg` and `lighter_bg`: Pi's bars and menus share one colour, and Zed's brown
		// elevated surface (#422f26) is a menu's, too loud across the top of every page.
		sidebar: "#1f181c",
		raised: "#362d30",
		// Between the background and Zed's border (its muted text colour, too loud for a hairline).
		strokeSubtle: "#4a3d3f",
		secondary: "#a58c82",
		tertiary: "#a58c82",
		accent: "#c87d2a",
		accentSolid: "#c87d2a",
		accentOnSolid: "#292025",
		danger: "#cf7358",
		dangerSolid: "#cf7358",
		success: "#9fad68",
		successSolid: "#9fad68",
		warning: "#c8964b",
		warningSolid: "#c8964b",
		// Zed's `hint`; its `info` is the accent's orange, too close to the warning.
		info: "#9eb8b2",
		infoSolid: "#9eb8b2",
	},
};
