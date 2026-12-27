// A theme as a small picture of itself: its text, its selection, its cursor and its first eight terminal colours, on its
// own background. Always the palette as it was copied, whatever the page corrects.

import type { CSSProperties } from "react";
import type { ThemeData } from "./themes/theme.ts";
import styles from "./themes.module.css";

export function ThemeCard({ theme }: { readonly theme: ThemeData }) {
	return (
		<span
			aria-hidden="true"
			className={styles.card}
			style={{ background: theme.background, color: theme.foreground } as CSSProperties}
		>
			<span className={styles.sample}>
				<span className={styles.letters}>Aa</span>
				<span className={styles.selection} style={{ background: theme.selection, color: theme.selectionText }}>
					~/
				</span>
				<span className={styles.cursor} style={{ background: theme.cursor, color: theme.cursorText }}>
					_
				</span>
			</span>
			<Dots theme={theme} />
		</span>
	);
}

/** The first eight terminal colours, a stack of coins. */
export function Dots({ theme }: { readonly theme: ThemeData }) {
	return (
		<span className={styles.dots} style={{ "--behind": theme.background } as CSSProperties}>
			{theme.ansi
				.split(" ")
				.slice(0, 8)
				.map((color, at) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a colour's place is what it is; two may be the same colour.
					<span key={at} style={{ background: color }} />
				))}
		</span>
	);
}

/** A theme's paper: the page with its sidebar down one side, and a word in its ink. */
export function Sheet({ theme }: { readonly theme: ThemeData }) {
	const { background, foreground, roles } = theme;
	return (
		<span
			aria-hidden="true"
			className={styles.sheet}
			style={{ borderInlineStartColor: roles.sidebar, background, color: foreground }}
		>
			Aa
		</span>
	);
}
