import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Resvg, type ResvgRenderOptions } from "@resvg/resvg-js";
import { ADAPTIVE_STYLE, renderIconInner } from "../generate-icons.ts";
import { CATALOG_COLOURS, CATALOG_FONTS, NIPHRA_ROOT } from "./catalog-theme.ts";

export const OG_WIDTH = 1280;
export const OG_HEIGHT = 640;

export type SocialCard = {
	title: string;
	description: string;
	icon: string;
};

type Scheme = "light" | "dark" | "adaptive";
const TEXT_X = 512;
const TEXT_WIDTH = 680;
const DESC_SIZE = 35;
const ADDRESS = "ronsanzone.github.io/pi-roam-plugins";
const SVG_NS = "http://www.w3.org/2000/svg";
const RASTER_FONTS = ["NiphraSans-latin", "NiphraMono-latin"];
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function xml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function textSvg(text: string, font: keyof typeof CATALOG_FONTS, size: number, x: number, y: number, attrs = "") {
	// resvg resolves multi-word family names in SVG presentation attributes without CSS quotes.
	const family = CATALOG_FONTS[font].replaceAll('"', "");
	return `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" ${attrs}>${xml(text)}</text>`;
}

function width(
	text: string,
	size: number,
	options: ResvgRenderOptions,
	font: keyof typeof CATALOG_FONTS = "sans",
): number {
	const probe = `<svg xmlns="${SVG_NS}" width="${OG_WIDTH}" height="${OG_HEIGHT}">${textSvg(text, font, size, 20, 200)}</svg>`;
	const bounds = new Resvg(probe, options).getBBox();
	return bounds ? bounds.x + bounds.width - 20 : 0;
}

function ellipsize(text: string, fits: (text: string) => boolean, wholeWords = false): string {
	const pieces = [...graphemes.segment(text)].map(({ segment }) => segment);
	let low = 0;
	let high = pieces.length;
	while (low < high) {
		const mid = Math.ceil((low + high) / 2);
		if (fits(`${pieces.slice(0, mid).join("").trimEnd()}…`)) low = mid;
		else high = mid - 1;
	}
	let prefix = pieces.slice(0, low).join("");
	if (wholeWords && low < pieces.length && /\S$/u.test(prefix) && /\S/u.test(pieces[low])) {
		const complete = prefix.replace(/\s+\S+$/u, "");
		if (complete !== prefix) prefix = complete;
	}
	return `${prefix.trimEnd()}…`;
}

/** Wrap at rendered glyph widths. Keep prose whole where possible; clamp only the last line. */
export function wrapSocialDescription(description: string, fits: (text: string) => boolean, maxLines = 4): string[] {
	const words = description.trim().split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let line = "";
	for (const word of words) {
		const candidate = line ? `${line} ${word}` : word;
		if (fits(candidate)) {
			line = candidate;
			continue;
		}
		if (lines.length === maxLines - 1 || !line) return [...lines, ellipsize(candidate, fits, true)];
		lines.push(line);
		if (!fits(word)) return [...lines, ellipsize(word, fits)];
		line = word;
	}
	return line ? [...lines, line] : lines;
}

function layout(card: SocialCard, options: ResvgRenderOptions) {
	let titleSize = 80;
	while (titleSize > 40 && width(card.title, titleSize, options) > TEXT_WIDTH) titleSize -= 2;
	return {
		titleSize,
		title: card.title,
		lines: wrapSocialDescription(card.description, (text) => width(text, DESC_SIZE, options) <= TEXT_WIDTH),
	};
}

/** Paper, the icon large at the left, and what it is at the right: no frame, no label. */
function svg(card: SocialCard, placed: ReturnType<typeof layout>, scheme: Scheme, options: ResvgRenderOptions): string {
	const { paper, fg, muted } = CATALOG_COLOURS[scheme === "dark" ? "dark" : "light"];
	const dark = CATALOG_COLOURS.dark;
	const adaptive =
		scheme === "adaptive"
			? `${ADAPTIVE_STYLE}
  <style>@media (prefers-color-scheme: dark) { .paper { fill: ${dark.paper}; } #og-title path { fill: ${dark.fg}; } #og-address path, [id^="og-line-"] path { fill: ${dark.muted}; } }</style>`
			: "";
	// The title and its lines stand in the middle together, a little above it for the address below.
	const top = 300 - (placed.titleSize + placed.lines.length * 48) / 2;
	const letters = [
		textSvg(placed.title, "sans", placed.titleSize, TEXT_X, top + placed.titleSize * 0.8, `id="og-title" fill="${fg}"`),
		...placed.lines.map((line, i) =>
			textSvg(line, "sans", DESC_SIZE, TEXT_X, top + placed.titleSize + 52 + i * 48, `id="og-line-${i}" fill="${muted}"`),
		),
		textSvg(ADDRESS, "sans", 25, TEXT_X, 562, `id="og-address" fill="${muted}"`),
	].join("\n  ");
	let lettering = letters;
	if (scheme === "adaptive") {
		// Browsers load no fonts for an SVG picture: draw the letters as shapes. The title and description hold the words.
		const outlines = new Resvg(`<svg xmlns="${SVG_NS}" width="${OG_WIDTH}" height="${OG_HEIGHT}">${letters}</svg>`, options).toString();
		lettering = outlines.slice(outlines.indexOf(">") + 1, outlines.lastIndexOf("</svg>"));
	}
	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="${SVG_NS}" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" role="img" aria-labelledby="card-title card-description">
  <title id="card-title">${xml(card.title)}</title>
  <desc id="card-description">${xml(card.description)}</desc>
  ${adaptive}
  <rect class="paper" width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${paper}"/>
  <g transform="translate(88 152) scale(5.25)" fill="none">
${renderIconInner(card.icon, scheme)}
  </g>
  ${lettering}
</svg>
`;
}

export async function writeSocialCards(dir: string, cards: ReadonlyMap<string, SocialCard>): Promise<void> {
	// resvg reads OpenType files; the browser uses the original WOFF2 assets.
	const { decompress } = (await import("wawoff2")) as { decompress(bytes: Uint8Array): Promise<Uint8Array> };
	const scratch = mkdtempSync(join(tmpdir(), "pi-roam-social-fonts-"));
	try {
		const fontFiles: string[] = [];
		for (const name of RASTER_FONTS) {
			const file = join(scratch, `${name}.ttf`);
			writeFileSync(file, await decompress(readFileSync(join(NIPHRA_ROOT, "files", `${name}.woff2`))));
			fontFiles.push(file);
		}
		const options: ResvgRenderOptions = { font: { fontFiles, loadSystemFonts: false } };
		for (const [slug, card] of cards) {
			const placed = layout(card, options);
			writeFileSync(join(dir, `${slug}.svg`), svg(card, placed, "adaptive", options));
			for (const [scheme, name] of [
				["light", slug],
				["dark", `${slug}-dark`],
			] as const) {
				const rendered = new Resvg(svg(card, placed, scheme, options), options).render();
				writeFileSync(join(dir, `${name}.png`), rendered.asPng());
			}
		}
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}
