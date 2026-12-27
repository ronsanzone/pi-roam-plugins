// The papers a light theme can stand on in the place of its own: the page and the sidebar. The inks stay the theme's,
// its thin lines too; `tokens.ts` darkens an ink by the little a deeper paper asks for. Cream is measured from Midori's
// MD paper and Cotton is its cotton paper, lightened; the others are mixed by eye. The owner chose them on Yama-budo.

import type { ThemeData } from "./theme.ts";

const SHEETS = {
	cotton: { background: "#f0efec", sidebar: "#e3e1dc" },
	natural: { background: "#f1efe7", sidebar: "#e4e1d7" },
	ivory: { background: "#f1eee2", sidebar: "#e4e0d1" },
	cream: { background: "#edead9", sidebar: "#e1ddc6" },
	linen: { background: "#f0ebe2", sidebar: "#e5ded1" },
	rose: { background: "#f3edea", sidebar: "#e9dfdb" },
} as const;

/** A paper by its name, or the one each theme comes with. */
export type Paper = keyof typeof SHEETS | "own";

export const PAPERS: readonly Paper[] = ["own", ...(Object.keys(SHEETS) as (keyof typeof SHEETS)[])];

export const isPaper = (value: unknown): value is Paper => PAPERS.some((paper) => paper === value);

const laid = new Map<string, ThemeData>();

/** `theme` on `paper`, the same object each time; a dark theme has none and stays as it is. */
export function onPaper(theme: ThemeData, paper: Paper): ThemeData {
	if (paper === "own" || theme.appearance === "dark" || theme.background === SHEETS[paper].background) return theme;
	const key = `${theme.id} ${paper}`;
	let sheet = laid.get(key);
	if (sheet === undefined) {
		const { background, sidebar } = SHEETS[paper];
		sheet = { ...theme, background, roles: { ...theme.roles, sidebar } };
		laid.set(key, sheet);
	}
	return sheet;
}

/** The paper each light theme was put on, by the theme's id; none: its own. */
export type Papers = { readonly [theme: string]: string };

/** `theme` on the paper `papers` has for it; one no longer here is its own. */
export function laidOn(theme: ThemeData, papers: Papers): ThemeData {
	const paper = papers[theme.id];
	return isPaper(paper) ? onPaper(theme, paper) : theme;
}

/** The papers to offer under `theme`: one that is its own already is not named twice. */
export const papersFor = (theme: ThemeData): readonly Paper[] =>
	PAPERS.filter((paper) => paper === "own" || onPaper(theme, paper) !== theme);
