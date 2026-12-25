// The greys of the Threads look, as a theme for each appearance: near-black on near-white and back, with no accent
// colour, so colour is left to say only how things stand (a failure, a success, a warning, added and removed lines). The
// neutrals, the hairlines and the status colours are those of Amp's own pages (ampcode.com's stylesheet, read in
// December 2026); the terminal's other colours are chosen to sit with them. Either goes with any look, and the look with
// any theme.

import type { ThemeData } from "./theme.ts";

export const THREADS_DARK: ThemeData = {
	id: "threads-dark",
	name: "Threads Dark",
	appearance: "dark",
	background: "#121212",
	foreground: "#f5f5f5",
	cursor: "#f5f5f5",
	cursorText: "#121212",
	selection: "#3a3a3a",
	selectionText: "#f5f5f5",
	ansi: "#121212 #d67670 #4ba86e #d6a038 #5b9be0 #a28fe1 #30beb1 #d6d6d6 #6b6b6b #ef625d #6cc48a #ffd54a #7fb2ea #b9a9ee #5fd3c8 #ffffff",
	roles: {
		sidebar: "#0c0c0c",
		raised: "#1c1c1c",
		strokeSubtle: "#2a2a2a",
		secondary: "#a3a3a3",
		tertiary: "#8a8a8a",
		accent: "#ebebeb",
		accentSolid: "#ebebeb",
		accentOnSolid: "#0c0c0c",
		danger: "#d67670",
		dangerSolid: "#d67670",
		success: "#4ba86e",
		successSolid: "#4ba86e",
		warning: "#d6a038",
		warningSolid: "#d6a038",
		info: "#5b9be0",
		infoSolid: "#5b9be0",
	},
};

export const THREADS_LIGHT: ThemeData = {
	id: "threads-light",
	name: "Threads Light",
	appearance: "light",
	background: "#fcfcfc",
	foreground: "#0c0c0c",
	cursor: "#0c0c0c",
	cursorText: "#fcfcfc",
	selection: "#d9d9d9",
	selectionText: "#0c0c0c",
	ansi: "#0c0c0c #c44f4a #2f8052 #a07013 #3a72b8 #462b7e #26a89c #595959 #808080 #b91510 #3b9763 #8a6500 #446f99 #6a4fb0 #1f8f85 #292929",
	roles: {
		sidebar: "#ededed",
		raised: "#ffffff",
		strokeSubtle: "#dedede",
		secondary: "#595959",
		tertiary: "#6f6f6f",
		accent: "#141414",
		accentSolid: "#141414",
		accentOnSolid: "#fafafa",
		danger: "#c44f4a",
		dangerSolid: "#c44f4a",
		success: "#2f8052",
		successSolid: "#2f8052",
		warning: "#a07013",
		warningSolid: "#a07013",
		info: "#3a72b8",
		infoSolid: "#3a72b8",
	},
};
