// A bot's figure: the letter π in a bowler with a pipe, on a grid of 16 by 16 small squares with a hairline between
// them, as Pi's app tiles and this catalog's icons are drawn. The bar is its head, the strokes its legs: it steps and
// smokes at work, lifts its hat with an answer, loses a leg on a failure and folds up to sleep. The words beside it say
// the same, so it is hidden from assistive technology.
import type { ReactNode } from "react";
import styles from "./bots.module.css";
import type { Mood } from "./rules.ts";

/** The colours by the letter that draws them (`bots.module.css`); `W` is an eye's light. */
type Ink = "T" | "E" | "H" | "C" | "F" | "B" | "Y" | "O" | "R" | "K" | "W" | "P";
/** Colours one square wide or part of a face: never shaded. */
const PLAIN = new Set(["F", "H", "K", "W", "P"]);
/** The gap between two squares, as a part of a square's side. */
const GAP = 0.2;

/** A tile's shade: a fixed scatter, so the figure looks laid by hand and never flickers. */
const shadeOf = (x: number, y: number) =>
	[undefined, "light", undefined, "deep", undefined, undefined, "light", undefined][(x * 7 + y * 13 + x * y * 3) % 8];

/** The squares of `rows` with their first at column `x`, row `y`; a dot is no square. */
function squares(rows: readonly string[], x: number, y: number): ReactNode {
	return rows.flatMap((row, down) =>
		[...row].flatMap((ink, along) =>
			ink === "."
				? []
				: [
						<rect
							data-ink={ink satisfies string as Ink}
							data-shade={PLAIN.has(ink) ? undefined : shadeOf(x + along, y + down)}
							height={1 - GAP}
							key={`${x + along}:${y + down}`}
							width={1 - GAP}
							x={x + along + GAP / 2}
							y={y + down + GAP / 2}
						/>,
					],
		),
	);
}

const HAT = squares(["....TTTTT....", "...TTTTTTT...", "..TTTTTTTTT..", "E.HHHHHHHHH.E", "EEEEEEEEEEEEE"], 0, 0);
const headOf = (ink: "C" | "F") =>
	squares(
		["..CCCCCCCCCCC", ".CCCCCCCCCCCC", "CCCCCCCCCCCCC", "CCCCCCCCCCCCC", "CCCCCCCCCCCCC"].map((row) =>
			row.replaceAll("C", ink),
		),
		0,
		5,
	);
const HEAD = headOf("C");
const FAILED_HEAD = headOf("F");
/** The bar's drooping left end. */
const DROOP = squares(["CC", "C"], 0, 10);
const FAILED_DROOP = squares(["FF", "F"], 0, 10);

const EYES: Record<Mood, ReactNode> = {
	idle: <g className={styles.blink}>{squares(["KW...KW", "KK...KK"], 3, 7)}</g>,
	working: <g className={styles.look}>{squares(["KW...KW", "KK...KK"], 2, 7)}</g>,
	answer: squares([".W....W.", "W.W..W.W"], 2, 7),
	failed: squares(["W.W..W.W", ".W....W.", "W.W..W.W"], 2, 6),
	asleep: squares(["WWW..WWW"], 2, 8),
};
const MOUTH = squares(["KKK"], 5, 9);

const LEFT = squares(["BBB", "BBB", "BBB"], 3, 10);
const LEFT_FOOT = squares([".BBB", ".BBB", "BBBB"], 2, 13);
const RIGHT = squares(["YYY", "YYY", "YYY"], 8, 10);
const RIGHT_FOOT = squares(["YYY..", "YYY..", "YYYYY"], 8, 13);
const PIPE = (
	<>
		{squares(["OO", "OO"], 14, 7)}
		{squares(["RRRRR"], 11, 9)}
	</>
);
const SMOKE = (
	<>
		<g className={styles.puff}>{squares(["P"], 14, 5)}</g>
		<g className={styles.puff}>{squares(["P"], 15, 5)}</g>
	</>
);

const FIGURE: Record<Mood, ReactNode> = {
	idle: (
		<>
			{LEFT}
			{LEFT_FOOT}
			{RIGHT}
			{RIGHT_FOOT}
			{HEAD}
			{DROOP}
			{EYES.idle}
			{PIPE}
			{HAT}
		</>
	),
	working: (
		<>
			{LEFT}
			<g className={styles.step}>{LEFT_FOOT}</g>
			{RIGHT}
			<g className={styles.step}>{RIGHT_FOOT}</g>
			{HEAD}
			{DROOP}
			{EYES.working}
			{PIPE}
			{SMOKE}
			{HAT}
		</>
	),
	answer: (
		<>
			{LEFT}
			{LEFT_FOOT}
			{RIGHT}
			{RIGHT_FOOT}
			<g className={styles.hop}>
				{HEAD}
				{DROOP}
				{EYES.answer}
				{MOUTH}
				{PIPE}
				<g className={styles.lift}>{HAT}</g>
			</g>
		</>
	),
	failed: (
		<>
			{LEFT}
			{LEFT_FOOT}
			{squares(["YYYYYYY", "YYYYYYY"], 8, 14)}
			{FAILED_HEAD}
			{FAILED_DROOP}
			{EYES.failed}
			<g transform="translate(3 0)">{HAT}</g>
		</>
	),
	asleep: (
		<>
			{squares(["BBB..YYY"], 3, 14)}
			{squares(["BBBBB...YYYYYYY"], 0, 15)}
			<g transform="translate(0 4)">
				{HEAD}
				{DROOP}
				{EYES.asleep}
				<g transform="translate(0 2)">{HAT}</g>
			</g>
		</>
	),
};

/** The head and hat alone, for the title bar: at its size the whole figure's face is too small to read. */
const BUST: Record<Mood, ReactNode> = {
	idle: (
		<>
			{HEAD}
			{EYES.idle}
			{HAT}
		</>
	),
	working: (
		<>
			{HEAD}
			{EYES.working}
			{HAT}
		</>
	),
	answer: (
		<>
			{HEAD}
			{EYES.answer}
			{MOUTH}
			<g className={styles.lift}>{HAT}</g>
		</>
	),
	failed: (
		<>
			{FAILED_HEAD}
			{EYES.failed}
			<g transform="translate(1 0)">{HAT}</g>
		</>
	),
	asleep: (
		<>
			{HEAD}
			{EYES.asleep}
			<g transform="translate(0 2)">{HAT}</g>
		</>
	),
};

/** A square with its gap, in CSS pixels: 2 and a hairline of a half, whole pixels on a sharp screen. */
const PITCH = 2.5;
/** The clothes' colours in turn, so several bots differ: the theme's accent first (`bots.module.css`). */
const HATS = 4;

export function Face({
	mood,
	turn,
	bust = false,
}: {
	readonly mood: Mood;
	readonly turn: number;
	readonly bust?: boolean;
}) {
	const [columns, rows] = bust ? [13, 10] : [16, 16];
	return (
		<svg
			aria-hidden="true"
			className={styles.face}
			data-bot-face={mood}
			data-hat={turn % HATS}
			focusable="false"
			height={rows * PITCH}
			viewBox={`0 0 ${columns} ${rows}`}
			width={columns * PITCH}
		>
			{(bust ? BUST : FIGURE)[mood]}
		</svg>
	);
}
