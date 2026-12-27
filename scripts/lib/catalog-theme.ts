import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAIRS } from "../../plugins/themes/themes/pairs.ts";
import type { ThemeData } from "../../plugins/themes/themes/theme.ts";

/** Pi Roam's own typefaces: Sans for all there is to read, Mono for what you type. */
export const CATALOG_FONTS = {
	sans: '"Niphra Sans", "Helvetica Neue", Arial, sans-serif',
	mono: '"Niphra Mono", "SFMono-Regular", ui-monospace, Menlo, Monaco, Consolas, monospace',
} as const;

export const NIPHRA_ROOT = dirname(fileURLToPath(import.meta.resolve("@earendil-works/elanor-fonts/niphra-sans.css")));

/** Publish the original WOFF2 files and OFL notices from the pinned Pi Roam font package. */
export function publishCatalogFonts(assets: string): string {
	const { version } = JSON.parse(readFileSync(join(NIPHRA_ROOT, "package.json"), "utf8")) as { version: string };
	const folder = `fonts/niphra-${version}`;
	const out = join(assets, folder);
	mkdirSync(out, { recursive: true });
	cpSync(join(NIPHRA_ROOT, "files"), join(out, "files"), {
		recursive: true,
		filter: (src) => src === join(NIPHRA_ROOT, "files") || /[/\\]Niphra(?:Sans|Mono)[^/\\]*\.woff2$/u.test(src),
	});
	cpSync(join(NIPHRA_ROOT, "licenses"), join(out, "licenses"), {
		recursive: true,
		filter: (src) => src === join(NIPHRA_ROOT, "licenses") || /[/\\]niphra-[^/\\]+\.txt$/u.test(src),
	});
	return ["sans", "mono"]
		.map((family) =>
			readFileSync(join(NIPHRA_ROOT, `niphra-${family}.css`), "utf8").replaceAll(
				"url('./files/",
				`url('./${folder}/files/`,
			),
		)
		.join("\n");
}

/** The theme Yuki-akari, as `plugins/themes/themes/pairs.ts` has it: its day for light, its night for dark. */
const roles = (theme: ThemeData) => ({
	paper: theme.background,
	fg: theme.foreground,
	sidebar: theme.roles.sidebar!,
	raised: theme.roles.raised!,
	hairline: theme.roles.strokeSubtle!,
	muted: theme.roles.secondary!,
	link: theme.roles.accent!,
	solid: theme.roles.accentSolid!,
	onSolid: theme.roles.accentOnSolid!,
	selection: theme.selection,
});
const pair = PAIRS.find(({ id }) => id === "yuki-akari")!;
export const CATALOG_COLOURS = { light: roles(pair.light), dark: roles(pair.dark) } as const;
