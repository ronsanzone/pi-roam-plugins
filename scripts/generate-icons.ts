#!/usr/bin/env bun
/**
 * Deterministic generator for the `pi-roam-plugins` "Pi Mosaic & Wire" SVG icon system.
 *
 * Emits both Light (light background + dark lines) and Dark (dark background + light lines)
 * variants plus adaptive standalone SVGs:
 *  - `assets/icons/<slug>.svg`       (adaptive light/dark via CSS custom properties)
 *  - `assets/icons/light/<slug>.svg` (explicit static light icon: light tile + dark lines)
 *  - `assets/icons/dark/<slug>.svg`  (explicit static dark icon: dark tile + light lines)
 *  - `assets/icons/manifest.json`    (metadata & Pi Roam manifest icon mapping)
 *  - `assets/icons/contact-sheet.svg` (dual-surface dark + light reference sheet)
 *  - `plugins/<slug>/icon.svg`       (adaptive SVG synced into each implemented plugin)
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export type CellColor = "coral" | "blue" | "yellow" | "cyan" | "green" | "violet" | "claw";
export type TierId = "brand" | "starter" | "tier1" | "tier2" | "tier3" | "tier4" | "tier5";
export type IconColorScheme = "light" | "dark" | "adaptive";

export interface IconThemeTokens {
	tileBg: string;
	tileStroke: string;
	wireStroke: string;
	cells: Record<CellColor, string>;
}

/** Light mode: warm Elanor paper-graphite tile + crisp dark slate-charcoal lines. */
export const LIGHT_ICON_THEME: IconThemeTokens = {
	tileBg: "#F7F7F5",
	tileStroke: "#D4D7DF",
	wireStroke: "#1D2330",
	cells: {
		coral: "#E26B63",
		blue: "#3683AA",
		yellow: "#DC9D26",
		cyan: "#45A3AE",
		green: "#469B6E",
		violet: "#8471BE",
		claw: "#D64D3B",
	},
};

/** Dark mode: deep graphite-slate tile + crisp silver-slate lines. */
export const DARK_ICON_THEME: IconThemeTokens = {
	tileBg: "#16181F",
	tileStroke: "#2B3240",
	wireStroke: "#B8C4D6",
	cells: {
		coral: "#F08F88",
		blue: "#4D9ABF",
		yellow: "#F1BE58",
		cyan: "#83CCD2",
		green: "#6AB98E",
		violet: "#A798D6",
		claw: "#E05A47",
	},
};

export interface IconManifestItem {
	slug: string;
	title: string;
	pluginName: string | null;
	issueNumber: number | null;
	tier: TierId;
	tierLabel: string;
	roamManifestIcon: string | null;
	subtitle: string;
	summary: string;
	assetPath: string;
	lightAssetPath: string;
	darkAssetPath: string;
}

export const DEFAULT_ICON_SLUG = "_default";

function itemPaths(slug: string) {
	return {
		assetPath: `assets/icons/${slug}.svg`,
		lightAssetPath: `assets/icons/light/${slug}.svg`,
		darkAssetPath: `assets/icons/dark/${slug}.svg`,
	};
}

export const ICON_ITEMS: readonly IconManifestItem[] = [
	{
		slug: "brand",
		title: "pi-roam-plugins",
		pluginName: null,
		issueNumber: null,
		tier: "brand",
		tierLabel: "BRAND",
		roamManifestIcon: null,
		subtitle: "Catalog & Suite Mark",
		summary: "Suite emblem pairing a plugin socket wireframe with Pi Roam’s 4×4 intro-blocks mosaic.",
		...itemPaths("brand"),
	},
	{
		slug: "projects",
		title: "Project coordinator",
		pluginName: "ronsanzone.projects",
		issueNumber: null,
		tier: "tier1",
		tierLabel: "CORE",
		roamManifestIcon: "group",
		subtitle: "Goals & Worker Sessions",
		summary: "A long-lived coordinator session that starts workers and is woken when one finishes, fails or is stopped.",
		...itemPaths("projects"),
	},
	{
		slug: "bots",
		title: "Bots",
		pluginName: "ronsanzone.bots",
		issueNumber: null,
		tier: "tier1",
		tierLabel: "CORE",
		roamManifestIcon: "smart_toy",
		subtitle: "A Face in the Sidebar",
		summary: "Shows a project as a bot: a small π with a mood, a bubble of what it is doing, and its chats behind it.",
		...itemPaths("bots"),
	},
	{
		slug: "wake",
		title: "Wake",
		pluginName: "ronsanzone.wake",
		issueNumber: null,
		tier: "tier1",
		tierLabel: "CORE",
		roamManifestIcon: "calendar_month",
		subtitle: "Routines for a Session",
		summary: "Wakes a session’s agent with an instruction at the times you ask for, also after a restart.",
		...itemPaths("wake"),
	},
	{
		slug: "reach",
		title: "Reach",
		pluginName: "ronsanzone.reach",
		issueNumber: null,
		tier: "tier1",
		tierLabel: "CORE",
		roamManifestIcon: "bolt",
		subtitle: "Notifications on Your Devices",
		summary: "Notifications on your phone and other devices, sent from your own Roam.",
		...itemPaths("reach"),
	},
	{
		slug: "homescreen",
		title: "Home screen sign-in",
		pluginName: "ronsanzone.homescreen",
		issueNumber: null,
		tier: "tier1",
		tierLabel: "CORE",
		roamManifestIcon: "key",
		subtitle: "Paste a Sign-in Link",
		summary: "A box on the signed-out page to paste a sign-in link into, for home screen apps.",
		...itemPaths("homescreen"),
	},
	{
		slug: "duo",
		title: "Duo",
		pluginName: "ronsanzone.duo",
		issueNumber: null,
		tier: "tier1",
		tierLabel: "CORE",
		roamManifestIcon: "dock_to_right",
		subtitle: "iPhone Duo Layout",
		summary: "More room to read on the closed phone, two columns that meet at the fold on the open one.",
		...itemPaths("duo"),
	},
	{
		slug: "usage",
		title: "Usage",
		pluginName: "ronsanzone.usage",
		issueNumber: null,
		tier: "tier2",
		tierLabel: "OBS",
		roamManifestIcon: "monitoring",
		subtitle: "Tokens & Cost Burn",
		summary: "Per-provider token accounting, cache-hit efficiency, budget burn charts, and workspace cost rollups.",
		...itemPaths("usage"),
	},
	{
		slug: "subscriptions",
		title: "Subscriptions",
		pluginName: "ronsanzone.subscriptions",
		issueNumber: null,
		tier: "tier2",
		tierLabel: "OBS",
		roamManifestIcon: "dock_to_right",
		subtitle: "Subscription & Credit Meters",
		summary: "Provider subscription windows, pace markers, reset forecasts, and multi-account credit balances.",
		...itemPaths("subscriptions"),
	},
	{
		slug: "tldraw",
		title: "tldraw boards",
		pluginName: "ronsanzone.tldraw",
		issueNumber: null,
		tier: "tier3",
		tierLabel: "STUDIO",
		roamManifestIcon: "draw",
		subtitle: "Live tldraw Canvas",
		summary: "Live tldraw office boards beside a session, which its agents read, draw on and screenshot.",
		...itemPaths("tldraw"),
	},
	{
		slug: "themes",
		title: "Roam Themes",
		pluginName: "ronsanzone.themes",
		issueNumber: null,
		tier: "tier3",
		tierLabel: "STUDIO",
		roamManifestIcon: "visibility",
		subtitle: "44 Themes & 3 Looks",
		summary: "A color theme for light and one for dark, tried on live, and a look that reshapes Pi whatever the theme.",
		...itemPaths("themes"),
	},
];

export const TIER_COLOR_TOKEN: Record<TierId, CellColor> = {
	brand: "claw",
	starter: "cyan",
	tier1: "coral",
	tier2: "yellow",
	tier3: "blue",
	tier4: "green",
	tier5: "violet",
};

interface CellSpec {
	originX: number;
	originY: number;
	cellSize: number;
	cells: readonly (readonly [number, number, CellColor])[];
}

interface IconGeometrySpec {
	componentName?: string;
	wire: readonly string[];
	groups: readonly CellSpec[];
	polygons?: readonly (readonly [string, CellColor])[];
}

function fmtCoord(n: number): string {
	return Number(n.toFixed(2)).toString();
}

/**
 * Projects a 2x2 grid of mosaic squares onto an isometric parallelogram face
 * defined by `origin` and edge vectors `u` and `v`, preserving crisp inter-cell
 * and wireframe gaps in 3D perspective.
 */
function isoFaceQuads(
	origin: readonly [number, number],
	u: readonly [number, number],
	v: readonly [number, number],
	cells: readonly (readonly [number, number, CellColor])[],
): readonly (readonly [string, CellColor])[] {
	const bands: readonly [number, number][] = [
		[0.18, 0.46],
		[0.54, 0.82],
	];
	const pt = (s: number, t: number) =>
		`${fmtCoord(origin[0] + s * u[0] + t * v[0])},${fmtCoord(origin[1] + s * u[1] + t * v[1])}`;
	return cells.map(([col, row, color]) => {
		const [s0, s1] = bands[col]!;
		const [t0, t1] = bands[row]!;
		return [[pt(s0, t0), pt(s1, t0), pt(s1, t1), pt(s0, t1)].join(" "), color] as const;
	});
}

const PACKAGE_CUBE_SPEC: IconGeometrySpec = {
	wire: [
		`<polygon points="32,13 49,22.5 49,41.5 32,51 15,41.5 15,22.5"/>`,
		`<path d="M15 22.5L32 32L49 22.5M32 32V51"/>`,
	],
	groups: [],
	polygons: [
		...isoFaceQuads([32, 13], [17, 9.5], [-17, 9.5], [
			[0, 0, "yellow"],
			[1, 0, "coral"],
			[1, 1, "yellow"],
		]),
		...isoFaceQuads([15, 22.5], [17, 9.5], [0, 19], [
			[0, 0, "blue"],
			[1, 0, "cyan"],
			[0, 1, "green"],
			[1, 1, "blue"],
		]),
		...isoFaceQuads([32, 32], [17, -9.5], [0, 19], [
			[0, 0, "coral"],
			[1, 0, "green"],
			[0, 1, "yellow"],
		]),
	],
};

export const ICON_SPECS: Record<string, IconGeometrySpec> = {
	_default: PACKAGE_CUBE_SPEC,
	brand: {
		wire: [
			`<rect x="14" y="14" width="36" height="36" rx="6"/>`,
			`<path d="M26 14V10M38 14V10M50 26H54M50 38H54"/>`,
		],
		groups: [
			{
				originX: 20,
				originY: 20,
				cellSize: 5,
				cells: [
					[0, 0, "coral"],
					[0, 1, "coral"],
					[0, 2, "coral"],
					[1, 0, "blue"],
					[1, 2, "coral"],
					[2, 0, "blue"],
					[2, 1, "blue"],
					[2, 3, "yellow"],
					[3, 0, "blue"],
					[3, 3, "yellow"],
				],
			},
		],
	},
	projects: {
		wire: [
			`<rect x="24" y="13" width="16" height="14" rx="3"/>`,
			`<path d="M32 27V32M18 38V35Q18 32 21 32H43Q46 32 46 35V38M32 32V38"/>`,
		],
		groups: [
			{ originX: 26.5, originY: 17.5, cellSize: 5, cells: [[0, 0, "coral"], [0, 1, "yellow"]] },
			{ originX: 12.5, originY: 40, cellSize: 5, cells: [[0, 0, "blue"], [0, 1, "blue"], [1, 0, "cyan"]] },
			{ originX: 26.5, originY: 40, cellSize: 5, cells: [[0, 0, "blue"], [0, 1, "blue"], [1, 0, "cyan"], [1, 1, "cyan"]] },
			{ originX: 40.5, originY: 40, cellSize: 5, cells: [[0, 0, "blue"], [0, 1, "blue"]] },
		],
	},
	usage: {
		wire: [`<path d="M15 16V48H49"/>`, `<path d="M18 24L29 19L44 15" stroke-dasharray="2 3"/>`],
		groups: [
			{
				originX: 19,
				originY: 22,
				cellSize: 5,
				cells: [
					[3, 0, "blue"],
					[2, 1, "cyan"],
					[3, 1, "cyan"],
					[1, 2, "yellow"],
					[2, 2, "yellow"],
					[3, 2, "yellow"],
					[0, 3, "coral"],
					[1, 3, "coral"],
					[2, 3, "coral"],
					[3, 3, "coral"],
				],
			},
		],
	},
	subscriptions: {
		wire: [
			`<rect x="14" y="15" width="36" height="34" rx="4"/>`,
			`<path d="M25 15V49M29 25H46M29 35H46M29 45H46"/>`,
		],
		groups: [
			{
				originX: 17.5,
				originY: 20,
				cellSize: 4.5,
				cells: [
					[0, 0, "blue"],
					[1, 0, "cyan"],
				],
			},
			{
				originX: 29,
				originY: 18.5,
				cellSize: 4.4,
				cells: [
					[0, 0, "green"],
					[0, 1, "green"],
					[0, 2, "cyan"],
				],
			},
			{
				originX: 29,
				originY: 28.5,
				cellSize: 4.4,
				cells: [
					[0, 0, "blue"],
					[0, 1, "yellow"],
					[0, 2, "coral"],
				],
			},
			{
				originX: 29,
				originY: 38.5,
				cellSize: 4.4,
				cells: [
					[0, 0, "green"],
					[0, 1, "cyan"],
				],
			},
		],
	},
	bots: {
		wire: [`<path d="M15 24H49M21 24V21Q21 12.5 32 12.5Q43 12.5 43 21V24"/>`],
		groups: [
			{ originX: 17.5, originY: 27.5, cellSize: 5, cells: [[0, 0, "coral"], [0, 1, "coral"], [0, 2, "coral"], [0, 3, "coral"], [0, 4, "coral"]] },
			{ originX: 23.5, originY: 33.5, cellSize: 5, cells: [[0, 0, "blue"], [1, 0, "blue"], [2, 0, "blue"]] },
			{ originX: 35.5, originY: 33.5, cellSize: 5, cells: [[0, 0, "yellow"], [1, 0, "yellow"], [2, 0, "yellow"]] },
		],
	},
	wake: {
		wire: [`<circle cx="32" cy="34" r="17"/>`, `<path d="M32 23V34L39 38M17 16L12 21M47 16L52 21"/>`],
		groups: [
			{ originX: 21.5, originY: 36, cellSize: 5, cells: [[0, 0, "blue"], [0, 1, "cyan"], [1, 1, "blue"]] },
			{ originX: 34.5, originY: 24, cellSize: 5, cells: [[0, 0, "yellow"]] },
			{ originX: 33.5, originY: 41, cellSize: 5, cells: [[0, 0, "coral"]] },
		],
	},
	reach: {
		wire: [
			`<rect x="17" y="13" width="22" height="38" rx="5"/>`,
			`<path d="M25 46H31M44 24Q49 32 44 40M49 19Q57 32 49 45"/>`,
		],
		groups: [
			{ originX: 20.5, originY: 19, cellSize: 5, cells: [[0, 0, "yellow"], [0, 1, "blue"], [0, 2, "blue"], [1, 0, "cyan"], [1, 1, "cyan"]] },
			{ originX: 20.5, originY: 33, cellSize: 5, cells: [[0, 0, "coral"]] },
		],
	},
	duo: {
		wire: [`<rect x="12" y="16" width="40" height="32" rx="5"/>`, `<path d="M32 16V48M46.5 21V27"/>`],
		groups: [
			{ originX: 17, originY: 22, cellSize: 5, cells: [[0, 0, "blue"], [1, 0, "blue"], [1, 1, "cyan"]] },
			{ originX: 35.5, originY: 34, cellSize: 5, cells: [[0, 0, "coral"], [0, 1, "yellow"]] },
		],
	},
	homescreen: {
		wire: [`<rect x="19" y="12" width="26" height="40" rx="5"/>`, `<path d="M28.5 16.5H35.5M24 44H40"/>`],
		groups: [
			{
				originX: 23.5,
				originY: 22,
				cellSize: 5,
				cells: [
					[0, 0, "blue"],
					[0, 1, "cyan"],
					[0, 2, "blue"],
					[1, 0, "cyan"],
					[1, 1, "coral"],
					[2, 1, "yellow"],
				],
			},
		],
	},
	tldraw: {
		wire: [
			`<rect x="13" y="15" width="38" height="34" rx="4"/>`,
			`<path d="M18 42C22 34 26 46 30 38S36 34 38 36"/>`,
		],
		groups: [
			{ originX: 18, originY: 20, cellSize: 5, cells: [[0, 0, "blue"], [0, 1, "blue"], [1, 0, "cyan"], [1, 1, "cyan"]] },
			{ originX: 40, originY: 20, cellSize: 5, cells: [[0, 0, "yellow"]] },
			{ originX: 40, originY: 38, cellSize: 5, cells: [[0, 0, "coral"]] },
		],
	},
	themes: {
		wire: [
			`<rect x="14" y="15" width="36" height="34" rx="5"/>`,
			`<path d="M14 23H50"/>`,
			`<circle cx="19" cy="19" r="1.2"/>`,
		],
		groups: [
			{
				originX: 20,
				originY: 26.5,
				cellSize: 6.2,
				cells: [
					[0, 0, "coral"],
					[0, 1, "yellow"],
					[0, 2, "green"],
					[1, 0, "blue"],
					[1, 1, "cyan"],
					[1, 2, "violet"],
					[2, 0, "claw"],
					[2, 1, "yellow"],
					[2, 2, "blue"],
				],
			},
		],
	},
};

function fmtNum(n: number): string {
	return Number(n.toFixed(2)).toString();
}

function resolveColorMap(scheme: IconColorScheme): {
	tileBg: string;
	tileStroke: string;
	wireStroke: string;
	cell: (c: CellColor) => string;
} {
	if (scheme === "light") {
		return {
			tileBg: LIGHT_ICON_THEME.tileBg,
			tileStroke: LIGHT_ICON_THEME.tileStroke,
			wireStroke: LIGHT_ICON_THEME.wireStroke,
			cell: (c) => LIGHT_ICON_THEME.cells[c],
		};
	}
	if (scheme === "dark") {
		return {
			tileBg: DARK_ICON_THEME.tileBg,
			tileStroke: DARK_ICON_THEME.tileStroke,
			wireStroke: DARK_ICON_THEME.wireStroke,
			cell: (c) => DARK_ICON_THEME.cells[c],
		};
	}
	return {
		tileBg: `var(--pmw-bg, ${LIGHT_ICON_THEME.tileBg})`,
		tileStroke: `var(--pmw-frame, ${LIGHT_ICON_THEME.tileStroke})`,
		wireStroke: `var(--pmw-wire, ${LIGHT_ICON_THEME.wireStroke})`,
		cell: (c) => `var(--pmw-${c}, ${LIGHT_ICON_THEME.cells[c]})`,
	};
}

/** Compact CSS custom property block used only inside standalone adaptive `.svg` files. */
export const ADAPTIVE_SVG_STYLE = `<style>:root{color-scheme:light dark;--pmw-bg:${LIGHT_ICON_THEME.tileBg};--pmw-frame:${LIGHT_ICON_THEME.tileStroke};--pmw-wire:${LIGHT_ICON_THEME.wireStroke};--pmw-coral:${LIGHT_ICON_THEME.cells.coral};--pmw-blue:${LIGHT_ICON_THEME.cells.blue};--pmw-yellow:${LIGHT_ICON_THEME.cells.yellow};--pmw-cyan:${LIGHT_ICON_THEME.cells.cyan};--pmw-green:${LIGHT_ICON_THEME.cells.green};--pmw-violet:${LIGHT_ICON_THEME.cells.violet};--pmw-claw:${LIGHT_ICON_THEME.cells.claw}}@media(prefers-color-scheme:dark){:root{--pmw-bg:${DARK_ICON_THEME.tileBg};--pmw-frame:${DARK_ICON_THEME.tileStroke};--pmw-wire:${DARK_ICON_THEME.wireStroke};--pmw-coral:${DARK_ICON_THEME.cells.coral};--pmw-blue:${DARK_ICON_THEME.cells.blue};--pmw-yellow:${DARK_ICON_THEME.cells.yellow};--pmw-cyan:${DARK_ICON_THEME.cells.cyan};--pmw-green:${DARK_ICON_THEME.cells.green};--pmw-violet:${DARK_ICON_THEME.cells.violet};--pmw-claw:${DARK_ICON_THEME.cells.claw}}}</style>`;

function renderCellsXml(
	spec: IconGeometrySpec,
	cellColorFn: (c: CellColor) => string,
	indent = "  ",
): string {
	const elements: string[] = [];
	for (const g of spec.groups) {
		const pitch = g.cellSize + 1;
		for (const [row, col, color] of g.cells) {
			const x = fmtNum(g.originX + col * pitch);
			const y = fmtNum(g.originY + row * pitch);
			const s = fmtNum(g.cellSize);
			elements.push(`${indent}<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="0.8" fill="${cellColorFn(color)}"/>`);
		}
	}
	for (const [points, color] of spec.polygons ?? []) {
		elements.push(`${indent}<polygon points="${points}" fill="${cellColorFn(color)}"/>`);
	}
	return elements.join("\n");
}

/**
 * Renders the 4 inner layers of a Pi Mosaic & Wire icon:
 *  - `"light"`: static light background (`#F7F7F5`) + dark lines (`#1D2330`)
 *  - `"dark"`: static dark background (`#16181F`) + light lines (`#B8C4D6`)
 *  - `"adaptive"`: CSS custom-property (`--pmw-*`) layers with light fallbacks (zero `<style>` tag, ideal for inline HTML)
 */
export function renderMosaicIconInner(slug: string, scheme: IconColorScheme = "adaptive"): string {
	const spec = ICON_SPECS[slug] ?? ICON_SPECS[DEFAULT_ICON_SLUG];
	if (!spec) throw new Error(`Unknown icon slug: ${slug}`);
	const colors = resolveColorMap(scheme);
	return [
		`  <rect x="2" y="2" width="60" height="60" rx="14" fill="${colors.tileBg}" stroke="${colors.tileStroke}" stroke-width="1.5"/>`,
		`  <path d="M10 13V10H13M54 13V10H51M10 51V54H13M54 51V54H51" stroke="${colors.tileStroke}" stroke-width="1.2" stroke-linecap="round"/>`,
		`  <g stroke="${colors.wireStroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none">`,
		...spec.wire.map((w) => `    ${w}`),
		`  </g>`,
		renderCellsXml(spec, colors.cell, "  "),
	].join("\n");
}

/**
 * Renders only the inner wireframe + mosaic cells (no outer squircle pill outline or corner ticks),
 * used at small icon sizes (`<= 24px`) with `viewBox="8 8 48 48"` so small icons match native UI icons.
 */
export function renderMosaicGlyphInner(slug: string, scheme: IconColorScheme = "adaptive"): string {
	const spec = ICON_SPECS[slug] ?? ICON_SPECS[DEFAULT_ICON_SLUG];
	if (!spec) throw new Error(`Unknown icon slug: ${slug}`);
	const colors = resolveColorMap(scheme);
	return [
		`  <g stroke="${colors.wireStroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none">`,
		...spec.wire.map((w) => `    ${w}`),
		`  </g>`,
		renderCellsXml(spec, colors.cell, "  "),
	].join("\n");
}

/**
 * Renders a complete standalone `<svg>` document.
 * `"adaptive"` embeds the `:root` / `@media (prefers-color-scheme: dark)` token block;
 * `"light"` and `"dark"` emit pure static attribute-only SVGs.
 */
export function renderMosaicIcon(slug: string, scheme: IconColorScheme = "adaptive"): string {
	const styleLine = scheme === "adaptive" ? `  ${ADAPTIVE_SVG_STYLE}\n` : "";
	return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none">\n${styleLine}${renderMosaicIconInner(slug, scheme)}\n</svg>\n`;
}

function svgElementToJsx(xml: string, indent: string): string {
	const jsx = xml
		.replaceAll("stroke-width=", "strokeWidth=")
		.replaceAll("stroke-linecap=", "strokeLinecap=")
		.replaceAll("stroke-linejoin=", "strokeLinejoin=")
		.replaceAll("stroke-dasharray=", "strokeDasharray=");
	return `${indent}${jsx}`;
}

/**
 * Emits a React TSX component matching Elanor’s `ElanorIcon` contract (`size = 20` default,
 * `width`/`height` overrideable, `aria-hidden` unless labeled) and binding to Pi Roam’s
 * native `--semantic-color-*` light/dark tokens as well as catalog `--pmw-*` variables.
 */
export function renderPluginIconTsx(
	slug: string,
	componentName = ICON_SPECS[slug]?.componentName ?? `${slug[0]!.toUpperCase()}${slug.slice(1)}Icon`,
): string {
	const spec = ICON_SPECS[slug] ?? ICON_SPECS[DEFAULT_ICON_SLUG];
	if (!spec) throw new Error(`Unknown icon slug: ${slug}`);
	const wireLines = spec.wire.map((w) => svgElementToJsx(w, "\t\t\t\t")).join("\n");
	const cellLines = renderCellsXml(
		spec,
		(c) => `var(--pmw-${c}, ${LIGHT_ICON_THEME.cells[c]})`,
		"\t\t\t",
	);
	return `// Generated theme-adaptive Pi Mosaic & Wire icon component for \`${slug}\` (see DESIGN.md).
import type { SVGProps } from "react";

export interface ${componentName}Props extends SVGProps<SVGSVGElement> {
	readonly size?: number | string;
}

export function ${componentName}({ size = 20, ...props }: ${componentName}Props) {
	const named = props["aria-label"] != null || props["aria-labelledby"] != null;
	const rawSize = props.width ?? size;
	const numericSize = typeof rawSize === "number" ? rawSize : Number.parseFloat(String(rawSize));
	const compact = Number.isFinite(numericSize) && numericSize <= 24;
	return (
		<svg
			{...props}
			xmlns="http://www.w3.org/2000/svg"
			viewBox={compact ? "8 8 48 48" : "0 0 64 64"}
			width={rawSize}
			height={props.height ?? size}
			fill="none"
			role={props.role ?? (named ? "img" : undefined)}
			aria-hidden={props["aria-hidden"] ?? (named ? undefined : true)}
			focusable={props.focusable ?? "false"}
			data-${slug}-icon=""
		>
			{compact ? null : (
				<>
					<rect
						x="2"
						y="2"
						width="60"
						height="60"
						rx="14"
						fill="var(--pmw-bg, var(--semantic-color-background-surface, ${LIGHT_ICON_THEME.tileBg}))"
						stroke="var(--pmw-frame, var(--semantic-color-border-secondary, ${LIGHT_ICON_THEME.tileStroke}))"
						strokeWidth="1.5"
					/>
					<path
						d="M10 13V10H13M54 13V10H51M10 51V54H13M54 51V54H51"
						stroke="var(--pmw-frame, var(--semantic-color-border-secondary, ${LIGHT_ICON_THEME.tileStroke}))"
						strokeWidth="1.2"
						strokeLinecap="round"
					/>
				</>
			)}
			<g
				stroke={
					compact
						? "var(--pmw-wire, currentColor)"
						: "var(--pmw-wire, var(--semantic-color-text-primary, ${LIGHT_ICON_THEME.wireStroke}))"
				}
				strokeWidth={compact ? "2.2" : "1.8"}
				strokeLinecap="round"
				strokeLinejoin="round"
				fill="none"
			>
${wireLines.replaceAll("/>", " />")}
			</g>
${cellLines.replaceAll("/>", " />")}
		</svg>
	);
}
`;
}

function escapeXml(s: string): string {
	return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * Builds the reference contact sheet.
 * The sheet frame and typography adapt to system light/dark preferences via CSS variables,
 * while each card displays both explicit DARK and LIGHT icon specimen wells side-by-side.
 */
export function renderContactSheet(): string {
	const W = 1240;
	const cols = 5;
	const cardW = 216;
	const cardH = 178;
	const gapX = 20;
	const gapY = 18;
	const startX = 40;
	const startY = 148;
	const totalRows = Math.ceil(ICON_ITEMS.length / cols);
	const H = startY + totalRows * cardH + Math.max(0, totalRows - 1) * gapY + 36;

	const sheetStyle = `<style>:root{color-scheme:light dark;--cs-bg:#F6F6F3;--cs-card:#FFFFFF;--cs-border:#E2E2DE;--cs-fg:#171716;--cs-muted:#5E5E5A;--cs-subtle:#787873}@media(prefers-color-scheme:dark){:root{--cs-bg:#141413;--cs-card:#1C1C1B;--cs-border:#2E2E2C;--cs-fg:#F3F3F1;--cs-muted:#A6A6A1;--cs-subtle:#7D7D78}}</style>`;

	const cards = ICON_ITEMS.map((item, idx) => {
		const col = idx % cols;
		const row = Math.floor(idx / cols);
		const x = startX + col * (cardW + gapX);
		const y = startY + row * (cardH + gapY);
		const darkInner = renderMosaicIconInner(item.slug, "dark");
		const lightInner = renderMosaicIconInner(item.slug, "light");
		const smallGlyphInner = renderMosaicGlyphInner(item.slug, "light");
		const accent = LIGHT_ICON_THEME.cells[TIER_COLOR_TOKEN[item.tier]];
		const issueText = item.issueNumber !== null ? `#${item.issueNumber}` : item.slug === "brand" ? "REPO" : "v0.1";

		return `  <g transform="translate(${x}, ${y})">
    <rect width="${cardW}" height="${cardH}" rx="14" fill="var(--cs-card, #FFFFFF)" stroke="var(--cs-border, #E2E2DE)" stroke-width="1"/>
    <rect x="12" y="12" width="92" height="86" rx="11" fill="#18191E" stroke="#2A2E39" stroke-width="1"/>
    <rect x="112" y="12" width="92" height="86" rx="11" fill="#FCFCFA" stroke="#E4E4E0" stroke-width="1"/>
    <text x="58" y="24" font-size="8" font-weight="600" fill="#8E96A4" text-anchor="middle" letter-spacing="0.08em" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif">DARK</text>
    <text x="158" y="24" font-size="8" font-weight="600" fill="#6E6E6A" text-anchor="middle" letter-spacing="0.08em" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif">LIGHT</text>
    <svg x="27" y="29" width="62" height="62" viewBox="0 0 64 64" fill="none">
${darkInner}
    </svg>
    <svg x="119" y="30" width="52" height="52" viewBox="0 0 64 64" fill="none">
${lightInner}
    </svg>
    <svg x="176" y="60" width="22" height="22" viewBox="8 8 48 48" fill="none">
${smallGlyphInner}
    </svg>
    <rect x="14" y="108" width="46" height="16" rx="4" fill="${accent}" fill-opacity="0.15"/>
    <text x="37" y="119" font-size="9" font-weight="600" fill="${accent}" text-anchor="middle" letter-spacing="0.07em" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif">${escapeXml(item.tierLabel)}</text>
    <text x="66" y="119" font-size="10" font-weight="500" fill="var(--cs-subtle, #787873)" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${escapeXml(issueText)}</text>
    <text x="14" y="143" font-size="15.5" font-weight="400" fill="var(--cs-fg, #171716)" font-family="Iowan Old Style, Palatino Linotype, Charter, Georgia, serif">${escapeXml(item.title)}</text>
    <text x="14" y="161" font-size="11" fill="var(--cs-muted, #5E5E5A)" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif">${escapeXml(item.subtitle)}</text>
  </g>`;
	}).join("\n");

	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  ${sheetStyle}
  <rect width="${W}" height="${H}" fill="var(--cs-bg, #F6F6F3)"/>
  <rect x="40" y="32" width="${W - 80}" height="92" rx="16" fill="var(--cs-card, #FFFFFF)" stroke="var(--cs-border, #E2E2DE)"/>
  <rect x="66" y="57" width="9" height="9" rx="1.5" fill="${LIGHT_ICON_THEME.cells.coral}"/>
  <rect x="77" y="57" width="9" height="9" rx="1.5" fill="${LIGHT_ICON_THEME.cells.yellow}"/>
  <rect x="88" y="57" width="9" height="9" rx="1.5" fill="${LIGHT_ICON_THEME.cells.blue}"/>
  <rect x="99" y="57" width="9" height="9" rx="1.5" fill="${LIGHT_ICON_THEME.cells.cyan}"/>
  <text x="122" y="67" font-size="24" font-weight="400" fill="var(--cs-fg, #171716)" font-family="Iowan Old Style, Palatino Linotype, Charter, Georgia, serif">Pi Mosaic &amp; Wire — Dark &amp; Light Icon Sheet</text>
  <text x="122" y="94" font-size="12.5" fill="var(--cs-muted, #5E5E5A)" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif">System-adaptive vector assets · Light (#F7F7F5 tile + #1D2330 lines) &amp; Dark (#16181F tile + #B8C4D6 lines)</text>
  <text x="${W - 64}" y="66" font-size="10.5" font-weight="600" fill="var(--cs-muted, #5E5E5A)" text-anchor="end" letter-spacing="0.07em" font-family="system-ui, -apple-system, BlinkMacSystemFont, sans-serif">${ICON_ITEMS.length} ICONS · LIGHT &amp; DARK</text>
  <text x="${W - 64}" y="92" font-size="11" fill="var(--cs-subtle, #787873)" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">ronsanzone/pi-roam-plugins</text>
${cards}
</svg>\n`;
}

if (import.meta.main) {
	const repoRoot = resolve(import.meta.dir, "..");
	const iconsDir = join(repoRoot, "assets", "icons");
	const lightDir = join(iconsDir, "light");
	const darkDir = join(iconsDir, "dark");
	mkdirSync(lightDir, { recursive: true });
	mkdirSync(darkDir, { recursive: true });

	for (const item of ICON_ITEMS) {
		writeFileSync(join(iconsDir, `${item.slug}.svg`), renderMosaicIcon(item.slug, "adaptive"), "utf8");
		writeFileSync(join(lightDir, `${item.slug}.svg`), renderMosaicIcon(item.slug, "light"), "utf8");
		writeFileSync(join(darkDir, `${item.slug}.svg`), renderMosaicIcon(item.slug, "dark"), "utf8");
	}
	writeFileSync(join(iconsDir, `${DEFAULT_ICON_SLUG}.svg`), renderMosaicIcon(DEFAULT_ICON_SLUG, "adaptive"), "utf8");
	writeFileSync(join(lightDir, `${DEFAULT_ICON_SLUG}.svg`), renderMosaicIcon(DEFAULT_ICON_SLUG, "light"), "utf8");
	writeFileSync(join(darkDir, `${DEFAULT_ICON_SLUG}.svg`), renderMosaicIcon(DEFAULT_ICON_SLUG, "dark"), "utf8");

	const manifest = {
		version: 2,
		designSystem: "pi-mosaic-wire",
		themes: {
			light: LIGHT_ICON_THEME,
			dark: DARK_ICON_THEME,
		},
		icons: ICON_ITEMS,
	};
	writeFileSync(join(iconsDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
	writeFileSync(join(iconsDir, "contact-sheet.svg"), renderContactSheet(), "utf8");

	const pluginsDir = join(repoRoot, "plugins");
	if (existsSync(pluginsDir)) {
		for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
			if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
			const specSlug = ICON_SPECS[entry.name] ? entry.name : DEFAULT_ICON_SLUG;
			writeFileSync(join(pluginsDir, entry.name, "icon.svg"), renderMosaicIcon(specSlug, "adaptive"), "utf8");
			const tsxPath = join(pluginsDir, entry.name, "icon.tsx");
			const hasWebFacet =
				existsSync(tsxPath) ||
				existsSync(join(pluginsDir, entry.name, "web.tsx")) ||
				existsSync(join(pluginsDir, entry.name, "web.ts"));
			if (hasWebFacet) {
				writeFileSync(tsxPath, renderPluginIconTsx(entry.name), "utf8");
			}
		}
	}

	console.log(`Generated ${ICON_ITEMS.length} adaptive + light + dark Pi Mosaic & Wire icons + contact-sheet.svg`);
}
