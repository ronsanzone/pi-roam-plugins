// A bot's face: a five by five board of dots, the cousin of Pi's working mark. Lit dots make the eyes and the mouth, so
// the mood reads at the sidebar's size; the words beside it say the same, so it is hidden from assistive technology.
import styles from "./bots.module.css";
import type { Mood } from "./rules.ts";

/** The lit dots of each mood, as row and column. */
const LIT: Record<Mood, ReadonlySet<string>> = {
	idle: new Set(["11", "13", "21", "23"]),
	working: new Set(["11", "13", "21", "23"]),
	answer: new Set(["11", "13", "30", "34", "41", "42", "43"]),
	failed: new Set(["11", "13", "32", "41", "43"]),
	asleep: new Set(["20", "21", "23", "24"]),
};

const DOTS = [0, 1, 2, 3, 4].flatMap((y) =>
	[0, 1, 2, 3, 4].flatMap((x) => (x % 4 === 0 && y % 4 === 0 ? [] : [{ x, y, key: `${y}${x}` }])),
);

/** The bots' colours in turn: the first wears the theme's own. */
const TINTS = 4;

export function Face({ mood, size, turn }: { readonly mood: Mood; readonly size: number; readonly turn: number }) {
	return (
		<svg
			aria-hidden="true"
			className={styles.face}
			data-bot-face={mood}
			data-tint={turn % TINTS}
			height={size}
			viewBox="0 0 40 40"
			width={size}
		>
			{DOTS.map(({ x, y, key }) => {
				const lit = LIT[mood].has(key);
				return (
					<circle
						className={lit ? styles.lit : styles.dot}
						cx={4 + x * 8}
						cy={4 + y * 8}
						data-hue={(x + y) % 3}
						key={key}
						r={lit ? 4 : 2.4}
						style={mood === "working" && !lit ? { animationDelay: `${(x + y) * 0.14}s` } : undefined}
					/>
				);
			})}
		</svg>
	);
}
