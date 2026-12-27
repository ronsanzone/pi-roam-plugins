// A project's own icon in the sidebar: the glyphs a person chooses from, their colours, and the text the choice is
// kept as. Pure: no hooks, no page.

/** One side of a glyph's grid, in squares. */
export const GRID = 8;

/**
 * The glyphs, each a picture of `GRID` rows of `GRID` squares: `#` is a square in the icon's colour, `o` one in its
 * lighter second ink, a dot none. A name is what the choice is kept under: never rename one, a kept choice would turn
 * back into the folder.
 */
const PICTURES = {
	rocket: ["...##...", "..####..", "..#..#..", "..####..", ".######.", ".######.", "##.##.##", "...oo..."],
	flask: ["..####..", "...##...", "...##...", "..#..#..", ".#....#.", ".#oooo#.", "#oooooo#", "########"],
	book: ["#.######", "#.######", "#.##..##", "#.######", "#.######", "#.######", "#.######", "#.######"],
	wrench: [".....##.", "....##..", "....##.#", "....####", "...###..", "..###...", ".###....", "###....."],
	bug: [".#....#.", "..#..#..", "#.####.#", ".######.", "#.#oo#.#", ".######.", "#.####.#", "...##..."],
	leaf: [".....###", "...#####", "..###o##", ".###o###", ".##o###.", "##o###..", "#.###...", "#......."],
	bolt: ["....###.", "...###..", "..###...", ".######.", "...###..", "..###...", ".##.....", ".#......"],
	heart: [".##..##.", "#o######", "########", "########", ".######.", "..####..", "...##...", "........"],
	star: ["...##...", "...##...", "########", ".######.", "..####..", ".######.", ".##..##.", "##....##"],
	house: ["...##...", "..####..", ".######.", "########", ".######.", ".##oo##.", ".##oo##.", ".##oo##."],
	globe: ["..####..", ".#.##.#.", "#..##..#", "########", "########", "#..##..#", ".#.##.#.", "..####.."],
	chip: ["..#..#..", ".######.", "##oooo##", ".#oooo#.", ".#oooo#.", "##oooo##", ".######.", "..#..#.."],
	prompt: ["##......", ".##.....", "..##....", "...##...", "..##....", ".##.....", "##..oooo", "........"],
	bubble: [".#####..", "#######.", "#o#o#o#.", "#######.", ".#####..", ".##.....", ".#......", "........"],
	camera: ["........", ".###....", "########", "###..###", "###..###", "########", "########", "........"],
	note: ["..######", "..######", "..#....#", "..#....#", "..#....#", "###..###", "###..###", "........"],
	chart: ["......##", "......##", "...##.##", "...##.##", "##.##.##", "##.##.##", "##.##.##", "........"],
	key: [".####...", "##..##..", "##..##..", ".####...", "..##....", "..####..", "..##....", "..####.."],
	cup: [".o.o....", "..o.o...", "#####...", "#######.", "#####.#.", "#####.#.", "######..", "#####..."],
	flag: [".#######", ".######.", ".#####..", ".######.", ".#######", ".#......", ".#......", ".#......"],
	cube: ["..oooooo", ".ooooooo", "######oo", "######oo", "######oo", "######oo", "######o.", "######.."],
	pi: ["........", ".#######", "########", "#.##.##.", "..##.##.", "..##.##.", "..##.##.", ".##..###"],
	robot: ["...##...", ".######.", ".#.##.#.", "########", ".######.", ".#....#.", ".######.", "..#..#.."],
	cloud: ["........", "..###...", ".#####..", ".######.", "########", "########", ".######.", "........"],
	moon: ["..####..", ".####...", "###.....", "###.....", "###.....", "####...#", ".######.", "..####.."],
	sun: ["...##...", ".#....#.", "..####..", "#.####.#", "#.####.#", "..####..", ".#....#.", "...##..."],
	flame: ["...#....", "...##...", "..###...", "..####..", ".##o###.", ".#ooo##.", ".#ooo##.", "..####.."],
	gem: ["........", ".######.", "##o##o##", "########", ".######.", "..####..", "...##...", "........"],
	lock: ["..####..", ".##..##.", ".##..##.", "########", "###oo###", "###oo###", "########", "########"],
	tree: ["...##...", "..####..", ".######.", "..####..", ".######.", "########", "...oo...", "...oo..."],
	ghost: ["..####..", ".######.", "##o##o##", "########", "########", "########", "##.##.##", "#..##..#"],
	bell: ["...##...", "..####..", ".######.", ".######.", ".######.", ".######.", "########", "...##..."],
} as const satisfies Record<string, readonly string[]>;

export type GlyphName = keyof typeof PICTURES;
/** The glyphs in the order the picker shows them. */
export const GLYPHS = Object.keys(PICTURES) as readonly GlyphName[];

/**
 * The colours, the first the one a choice without a known colour gets. Each is a colour of the theme
 * (`glyphs.module.css`), so it changes with it.
 */
export const COLORS = ["accent", "coral", "green", "amber", "violet", "grey"] as const;
export type ColorName = (typeof COLORS)[number];

/** A person's choice for a project. */
export type ProjectIcon = { readonly glyph: GlyphName; readonly color: ColorName };

const isGlyph = (name: string): name is GlyphName => Object.hasOwn(PICTURES, name);
const isColor = (name: string): name is ColorName => (COLORS as readonly string[]).includes(name);

/**
 * The choice kept as `kept` (`rocket:coral`); `undefined`, the folder, for none and for a glyph this version doesn't
 * draw. A colour it doesn't know (a newer version's) is the first: the glyph still tells the project.
 */
export function readIcon(kept: unknown): ProjectIcon | undefined {
	if (typeof kept !== "string") return undefined;
	const [glyph = "", color = ""] = kept.split(":");
	if (!isGlyph(glyph)) return undefined;
	return { glyph, color: isColor(color) ? color : COLORS[0] };
}

/** `icon` as it is kept; the folder (`undefined`) as the empty text, which stores nothing. */
export const writeIcon = (icon: ProjectIcon | undefined): string =>
	icon === undefined ? "" : `${icon.glyph}:${icon.color}`;

/**
 * A square's shade: a fixed scatter, so a glyph looks laid by hand and never flickers. The same scatter as the Bots
 * figure's (`plugins/bots/face.tsx`), copied on purpose: a plugin imports nothing of another's. To be shared under
 * `shared/` when Bots is next touched.
 */
const shadeOf = (x: number, y: number) =>
	([undefined, "light", undefined, "deep", undefined, undefined, "light", undefined] as const)[
		(x * 7 + y * 13 + x * y * 3) % 8
	];

/** A square of a glyph: its column and row, whether it is in the second ink, and its shade. */
export type Square = {
	readonly x: number;
	readonly y: number;
	readonly second: boolean;
	readonly shade: "light" | "deep" | undefined;
};

/** The squares of the picture `rows`, row by row. The second ink is a highlight: one tone, never shaded. */
const squaresIn = (rows: readonly string[]): readonly Square[] =>
	rows.flatMap((row, y) =>
		[...row].flatMap((ink, x) =>
			ink === "." ? [] : [{ x, y, second: ink === "o", shade: ink === "o" ? undefined : shadeOf(x, y) }],
		),
	);

/** The squares of `glyph`. */
export const squaresOf = (glyph: GlyphName): readonly Square[] => squaresIn(PICTURES[glyph]);

/** A colour alone, as the picker shows it: a round patch of squares. */
export const SWATCH = squaresIn([
	"..####..",
	".######.",
	"########",
	"########",
	"########",
	"########",
	".######.",
	"..####..",
]);

/** How many glyphs the picker sets in a row. */
export const COLUMNS = 8;

/**
 * Where `key` takes the focus from place `at` of `count` choices set in rows of `columns`: a row up or down, staying
 * put where there is none; a row's ends with Home and End, the grid's own with `whole` (Ctrl held). `undefined` for
 * every other key: Left and Right are the control's own.
 */
export function gridStep(key: string, at: number, count: number, columns: number, whole: boolean): number | undefined {
	const start = at - (at % columns);
	switch (key) {
		case "ArrowUp":
			return at - columns >= 0 ? at - columns : at;
		case "ArrowDown":
			return at + columns < count ? at + columns : at;
		case "Home":
			return whole ? 0 : start;
		case "End":
			return whole ? count - 1 : Math.min(start + columns, count) - 1;
		default:
			return undefined;
	}
}

/**
 * What stands in a project's row in place of the folder: its glyph, or the folder, open while the row is (`fold`: the
 * rail's fold says so) or always (a place the person only passes through, which the rail always shows open).
 */
export type RowLook =
	| { readonly kind: "glyph"; readonly icon: ProjectIcon }
	| { readonly kind: "folder"; readonly open: "fold" | "always" };

/** How the row of a project looks whose reader stands at it as `presence` says, with their marks on it. */
export function lookOf(
	presence:
		| { readonly kind: "present"; readonly marks: Readonly<Record<string, unknown>> }
		| { readonly kind: "inert" },
	mark: string,
): RowLook {
	if (presence.kind === "inert") return { kind: "folder", open: "always" };
	const icon = readIcon(presence.marks[mark]);
	return icon === undefined ? { kind: "folder", open: "fold" } : { kind: "glyph", icon };
}
