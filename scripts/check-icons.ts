#!/usr/bin/env bun
/** Holds every icon to DESIGN.md: what `sync:icons` writes, in its colors, safe to put in any page. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	ADAPTIVE_STYLE,
	DEFAULT_ICON_SLUG,
	ICON_ITEMS,
	type IconScheme,
	ICON_COLORS,
	renderIcon,
	renderPluginIconTsx,
	SVG_ROOT,
} from "./generate-icons.ts";

export const MAX_ICON_BYTES = 3072;

const FORBIDDEN: readonly [RegExp, string][] = [
	[/\bid\s*=|url\(\s*#/i, "an id or a reference to one, which clashes once two icons share a page"],
	[/<(?:defs|\w*Gradient|filter|mask|clipPath|script|image|text)\b/i, "an element that needs an id, runs or loads something"],
	[/<!--/, "a comment"],
];

/** What is wrong with `svg` as an icon, in words; empty when nothing is. */
export function validateIcon(svg: string, label: string, scheme: IconScheme = "adaptive"): string[] {
	const errors: string[] = [];
	const bytes = Buffer.byteLength(svg);
	if (bytes > MAX_ICON_BYTES) errors.push(`${label}: ${bytes} bytes, more than ${MAX_ICON_BYTES}`);
	if (!svg.startsWith(SVG_ROOT)) errors.push(`${label}: must start with '${SVG_ROOT}'`);
	for (const [pattern, what] of FORBIDDEN) if (pattern.test(svg)) errors.push(`${label}: has ${what}`);
	if (svg.includes(ADAPTIVE_STYLE) !== (scheme === "adaptive")) {
		errors.push(`${label}: ${scheme === "adaptive" ? "lacks" : "must not have"} the style that follows light and dark`);
	}
	const allowed = new Set(scheme === "adaptive" ? [ICON_COLORS.light, ICON_COLORS.dark].flatMap(Object.values) : Object.values(ICON_COLORS[scheme]));
	for (const [color] of svg.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
		if (!allowed.has(color.toLowerCase())) errors.push(`${label}: ${color} is none of the theme's colors`);
	}
	return errors;
}

export function checkRepoIcons(root: string): string[] {
	const errors: string[] = [];
	const same = (path: string, wanted: string) => {
		const file = join(root, path);
		if (!existsSync(file)) errors.push(`${path} is missing (run: bun run sync:icons)`);
		else if (readFileSync(file, "utf8") !== wanted) errors.push(`${path} is out of date (run: bun run sync:icons)`);
	};
	for (const slug of [...ICON_ITEMS.map((item) => item.slug), DEFAULT_ICON_SLUG]) {
		for (const [dir, scheme] of [["", "adaptive"], ["light/", "light"], ["dark/", "dark"]] as const) {
			const path = `assets/icons/${dir}${slug}.svg`;
			errors.push(...validateIcon(renderIcon(slug, scheme), path, scheme));
			same(path, renderIcon(slug, scheme));
		}
	}
	const items = new Map(ICON_ITEMS.map((item) => [item.slug, item]));
	for (const entry of readdirSync(join(root, "plugins"), { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
		const slug = entry.name;
		const has = (file: string) => existsSync(join(root, "plugins", slug, file));
		same(`plugins/${slug}/icon.svg`, renderIcon(slug));
		if (has("web.tsx") || has("web.ts") || has("icon.tsx")) same(`plugins/${slug}/icon.tsx`, renderPluginIconTsx(slug));
		const item = items.get(slug);
		if (item === undefined) {
			errors.push(`plugins/${slug}: has no icon of its own (add it to ICON_ITEMS and ICON_SPECS)`);
			continue;
		}
		const manifest = JSON.parse(readFileSync(join(root, "plugins", slug, "plugin.json"), "utf8")) as { icon?: string; title?: string };
		if (manifest.icon !== item.roamManifestIcon) errors.push(`plugins/${slug}/plugin.json: "icon" should be "${item.roamManifestIcon}"`);
		if (manifest.title !== item.title) errors.push(`scripts/generate-icons.ts: ${slug} is called "${manifest.title}" now, not "${item.title}"`);
	}
	return errors;
}

if (import.meta.main) {
	const errors = checkRepoIcons(resolve(import.meta.dir, ".."));
	if (errors.length > 0) {
		console.error("Icons:");
		for (const error of errors) console.error(`  - ${error}`);
		process.exit(1);
	}
	console.log(`${ICON_ITEMS.length} icons are up to date.`);
}
