import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { contrast } from "./plugins/themes/color.ts";
import { THEMES } from "./plugins/themes/themes/catalogue.ts";
import { onPaper, PAPERS } from "./plugins/themes/themes/papers.ts";
import { PI_NEUTRALS } from "./plugins/themes/tokens.ts";
import { checkRepoIcons, validateIcon } from "./scripts/check-icons.ts";
import { CELL_TOKENS, type CellColor, colorsIn, ICON_COLORS, ICON_ITEMS, renderIcon, renderPluginIconTsx } from "./scripts/generate-icons.ts";

describe("icons", () => {
	test("the repository holds exactly what the generator writes", () => {
		expect(checkRepoIcons(resolve(import.meta.dir))).toEqual([]);
	});

	test("refuses ids, elements that need them, and other colors", () => {
		const icon = renderIcon("projects", "light");
		expect(validateIcon(icon, "icon", "light")).toEqual([]);
		for (const bad of [
			icon.replace("<path", '<path id="a"'),
			icon.replace("<path", "<text>a</text><path"),
			icon.replace(ICON_COLORS.light.coral, "#ff00ff"),
			renderIcon("projects", "dark"),
		]) {
			expect(validateIcon(bad, "icon", "light").length).toBeGreaterThan(0);
		}
	});

	test("every block reaches 3:1 on the page and in the sidebar in every theme on every paper, tinted or not", () => {
		for (const theme of THEMES.flatMap((each) => PAPERS.map((paper) => onPaper(each, paper)))) {
			for (const tint of [true, false]) {
				const colors = colorsIn(theme, tint);
				const grounds = tint ? [theme.background, theme.roles.sidebar] : [PI_NEUTRALS[theme.appearance].background];
				for (const cell of Object.keys(CELL_TOKENS) as CellColor[]) {
					const least = Math.min(...grounds.map((ground) => contrast(colors[cell], ground)));
					expect([theme.id, tint, cell, least >= 3]).toEqual([theme.id, tint, cell, true]);
				}
			}
		}
	});

	test("every plugin has a drawing of its own", () => {
		expect(new Set(["_default", ...ICON_ITEMS.map(({ slug }) => slug)].map((slug) => renderIcon(slug, "light"))).size).toBe(ICON_ITEMS.length + 1);
	});

	test("inside Pi an icon has no fixed color, and no tile at 24 pixels and less", () => {
		const tsx = renderPluginIconTsx("projects");
		expect(tsx).toContain("export function ProjectsIcon({ size = 20");
		expect(tsx).toContain('data-projects-icon=""');
		expect(tsx).toContain('small ? "8 8 48 48" : "0 0 64 64"');
		expect(tsx).not.toMatch(/#[0-9a-f]{6}/i);
	});
});
