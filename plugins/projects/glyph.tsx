// A project's own icon as the page draws it: its glyph, laid from small squares with a hairline between them, or the
// rail's folder where a person chose none. The row's name says what it is, so both are hidden from assistive technology.
import { FolderIcon, FolderOpenIcon } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { IconMark } from "./contract.ts";
import styles from "./glyphs.module.css";
import {
	type ColorName,
	type GlyphName,
	GRID,
	lookOf,
	type ProjectIcon,
	type Square,
	SWATCH,
	squaresOf,
} from "./glyphs.ts";

/** The gap between two squares, as a part of a square's side. */
const GAP = 0.25;

/** Squares in `color`, in the box of the rail's icons. */
function Mosaic({
	color,
	squares,
	glyph,
}: {
	readonly color: ColorName;
	readonly squares: readonly Square[];
	readonly glyph?: GlyphName;
}) {
	return (
		<svg
			aria-hidden="true"
			className={styles.glyph}
			data-color={color}
			data-projects-glyph={glyph}
			focusable="false"
			// A square of margin around the picture: the folder's own icon leaves as much of its box empty.
			viewBox={`-1 -1 ${GRID + 2} ${GRID + 2}`}
		>
			{squares.map(({ x, y, second, shade }) => (
				<rect
					data-ink={second ? "second" : undefined}
					data-shade={shade}
					height={1 - GAP}
					key={`${x}:${y}`}
					width={1 - GAP}
					x={x}
					y={y}
				/>
			))}
		</svg>
	);
}

/** `icon`'s glyph in its colour. */
export const Glyph = ({ icon }: { readonly icon: ProjectIcon }) => (
	<Mosaic color={icon.color} glyph={icon.glyph} squares={squaresOf(icon.glyph)} />
);

/** `color` alone, for the picker. */
export const Swatch = ({ color }: { readonly color: ColorName }) => <Mosaic color={color} squares={SWATCH} />;

/** The rail's folder as it stands in a row without an icon: closed, or open (`open`: always, or while the row's fold is). */
export function Folder({ open }: { readonly open: "fold" | "always" | "never" }) {
	if (open === "always") return <FolderOpenIcon data-projects-folder="open" />;
	if (open === "never") return <FolderIcon data-projects-folder="closed" />;
	// Both, and the stylesheet shows the one the fold around them asks for: the icon is not told whether its row is open.
	return (
		<>
			<FolderIcon className={styles.folderClosed} data-projects-folder="closed" />
			<FolderOpenIcon className={styles.folderOpen} data-projects-folder="open" />
		</>
	);
}

/** A project's icon in its rail row and its sheet's head: the person's own, else the folder as the rail draws it. */
export function ProjectRowIcon({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace") return null;
	const look = lookOf(row.presence, IconMark.name);
	return look.kind === "glyph" ? <Glyph icon={look.icon} /> : <Folder open={look.open} />;
}
