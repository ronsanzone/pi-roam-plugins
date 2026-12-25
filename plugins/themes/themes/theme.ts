// What a theme is: a terminal palette (as Ghostty and Rex have it) and the interface colours the token mapping starts
// from. Every colour is `#rrggbb`: Pi's terminal reads no `color(display-p3 …)`.

export type Appearance = "light" | "dark";

/** The interface colours a theme brings; `tokens.ts` derives the rest and corrects contrast. */
export type ThemeRoles = {
	/** Behind the sidebar. */
	readonly sidebar: string;
	/** Behind what floats: menus, tooltips. */
	readonly raised: string;
	/** Hairlines. */
	readonly strokeSubtle: string;
	/** Supporting text. */
	readonly secondary: string;
	/** The faintest text. */
	readonly tertiary: string;
	/** The accent as text, as a fill, and what stands on that fill. */
	readonly accent: string;
	readonly accentSolid: string;
	readonly accentOnSolid: string;
	/** Each status as text and as a fill. */
	readonly danger: string;
	readonly dangerSolid: string;
	readonly success: string;
	readonly successSolid: string;
	readonly warning: string;
	readonly warningSolid: string;
	readonly info: string;
	readonly infoSolid: string;
};

export type ThemeData = {
	readonly id: string;
	readonly name: string;
	readonly appearance: Appearance;
	readonly background: string;
	readonly foreground: string;
	readonly cursor: string;
	readonly cursorText: string;
	readonly selection: string;
	readonly selectionText: string;
	/** The 16 terminal colours, 0 to 15, separated by spaces. */
	readonly ansi: string;
	readonly roles: ThemeRoles;
};
