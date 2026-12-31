#!/usr/bin/env bun
/**
 * Writes the icons. The style is Pi Mosaic & Wire, from Rui Carmo's rcarmo/pi-roam-plugins (MIT); the colors are
 * ours: Yuki-akari on the site and GitHub, the theme in use inside Pi.
 *  - `assets/icons/<slug>.svg`      follows the reader's light or dark mode
 *  - `assets/icons/{light,dark}/`   one mode each, for GitHub, which drops style from pictures
 *  - `assets/icons/manifest.json`   what the issue triage reads
 *  - `plugins/<slug>/icon.svg`, and `icon.tsx` for a plugin with a page
 */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { mix } from "../plugins/themes/color.ts";
import { PAIRS } from "../plugins/themes/themes/pairs.ts";
import type { ThemeData } from "../plugins/themes/themes/theme.ts";
import { mapTheme, PI_NEUTRALS } from "../plugins/themes/tokens.ts";

export type IconScheme = "light" | "dark" | "adaptive";

/** The blocks' names in the original drawings, kept so the drawings can be compared; the colors are those below. */
export type CellColor = "coral" | "blue" | "yellow" | "cyan" | "green" | "violet" | "claw";

/**
 * Each block's color: one of Pi's tokens, and how much of it is left when thinned with the page. The shares keep every
 * block at 3:1 on the page and in the sidebar, in each of our themes (`icons.test.ts`).
 */
export const CELL_TOKENS: Readonly<Record<CellColor, readonly [token: string, percent: number]>> = {
	coral: ["background-fill-data-viz-200", 82],
	blue: ["text-link", 90],
	yellow: ["focus-ring", 90],
	cyan: ["text-link", 72],
	green: ["text-positive", 72],
	violet: ["focus-ring", 100],
	claw: ["background-fill-data-viz-200", 100],
};
const CELLS = Object.keys(CELL_TOKENS) as CellColor[];

export type IconColors = Readonly<Record<"tile" | "frame" | "wire" | CellColor, string>>;

/** The colors an icon has in `theme`, as solid ones. */
export function colorsIn(theme: ThemeData, tint = true): IconColors {
	const { tokens } = mapTheme(theme, tint);
	const token = (name: string) => tokens[`--semantic-color-${name}`]!;
	const page = tint ? theme.background : PI_NEUTRALS[theme.appearance].background;
	const cells = CELLS.map((cell) => [cell, mix(page, token(CELL_TOKENS[cell][0]), CELL_TOKENS[cell][1] / 100)]);
	return { tile: theme.roles.raised, frame: theme.roles.strokeSubtle, wire: theme.foreground, ...Object.fromEntries(cells) };
}

const yukiAkari = PAIRS.find(({ id }) => id === "yuki-akari")!;
export const ICON_COLORS = { light: colorsIn(yukiAkari.light), dark: colorsIn(yukiAkari.dark) } as const;

/** What an icon falls back to for a plugin that has none yet. */
export const DEFAULT_ICON_SLUG = "_default";

export interface IconItem {
	readonly slug: string;
	readonly title: string;
	readonly pluginName: string | null;
	/** The built-in icon Pi's list of plugins shows, which can't read ours. */
	readonly roamManifestIcon: string | null;
	/** Words an issue about this plugin is likely to use. */
	readonly summary: string;
}

const plugin = (slug: string, title: string, roamManifestIcon: string, summary: string): IconItem => ({
	slug,
	title,
	pluginName: `ronsanzone.${slug}`,
	roamManifestIcon,
	summary,
});

export const ICON_ITEMS: readonly IconItem[] = [
	{
		slug: "brand",
		title: "pi-roam-plugins",
		pluginName: null,
		roamManifestIcon: null,
		summary: "The repository, its catalog and its site.",
	},
	plugin("projects", "Project coordinator", "group",
		"A coordinator session that starts workers and is woken when one finishes, fails or is stopped."),
	plugin("wake", "Automations", "calendar_month",
		"Prompts, commands and code that run at set times, with a page for all of them."),
	plugin("reach", "Reach", "bolt",
		"Notifications, iMessage and Hark on the lock screen, with quiet hours."),
	plugin("bots", "Bots", "smart_toy",
		"Shows a project as a bot: a small π with a mood, a bubble of what it is doing, and its chats behind it."),
	plugin("apple", "Apple", "task_alt",
		"Apple Reminders in a project: lists on the phone, and an agent that adds and ticks off."),
	plugin("themes", "Roam Themes", "visibility",
		"Color themes for light and dark, looks that reshape Pi, and a studio to make themes in."),
	plugin("usage", "Usage", "monitoring",
		"Token, cost and prompt cache charts of the last 30 days."),
	plugin("subscriptions", "Subscriptions", "dock_to_right",
		"How much of each subscription's allowance is left, and whether it will last."),
	plugin("tldraw", "tldraw boards", "draw",
		"A tldraw canvas beside a session, which its agents read and draw on."),
	plugin("gneiss", "Gneiss", "layers",
		"A map of a large code change: its layers, flows, contracts and diffs, with notes and tours."),
	plugin("duo", "Duo", "dock_to_right",
		"Fits Pi to the iPhone Duo, closed and open."),
	plugin("panes", "Panes", "dock_to_right",
		"Icons and keys to split and zoom Pi's panes, on a computer, a phone and an iPhone Duo."),
	plugin("homescreen", "Home screen sign-in", "key",
		"A box to paste a sign-in link into, for Pi on a phone's home screen."),
	plugin("outlet", "Outlet", "plug_connect",
		"Lets programs on this machine pair with this Pi and use its models and agents."),
];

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
	gneiss: {
		wire: [
			`<path d="M21 13H41L52 27L48 47L36 51H19L12 38V24Z"/>`,
			`<path d="M12.5 28C22 24 30 33 51.5 28M12.5 39C24 35 34 44 49 40"/>`,
		],
		groups: [
			{ originX: 23, originY: 17.5, cellSize: 5, cells: [[0, 0, "blue"], [0, 1, "blue"], [0, 2, "cyan"]] },
			{ originX: 19, originY: 31.5, cellSize: 5, cells: [[0, 0, "cyan"], [0, 3, "yellow"]] },
			{ originX: 24, originY: 43, cellSize: 5, cells: [[0, 0, "coral"], [0, 1, "coral"]] },
		],
	},
	duo: {
		wire: [`<rect x="12" y="16" width="40" height="32" rx="5"/>`, `<path d="M32 16V48M46.5 21V27"/>`],
		groups: [
			{ originX: 17, originY: 22, cellSize: 5, cells: [[0, 0, "blue"], [1, 0, "blue"], [1, 1, "cyan"]] },
			{ originX: 35.5, originY: 34, cellSize: 5, cells: [[0, 0, "coral"], [0, 1, "yellow"]] },
		],
	},
	panes: {
		wire: [`<rect x="12" y="15" width="40" height="34" rx="5"/>`, `<path d="M28 15V49M28 35H52"/>`],
		groups: [
			{ originX: 34.5, originY: 19.5, cellSize: 5, cells: [[0, 0, "blue"], [0, 1, "cyan"], [1, 0, "cyan"], [1, 1, "coral"]] },
			{ originX: 17.5, originY: 20.5, cellSize: 5, cells: [[0, 0, "yellow"]] },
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
	apple: {
		wire: [
			`<rect x="14" y="13" width="36" height="38" rx="5"/>`,
			`<path d="M30 23H43M30 32H43M30 41H38"/>`,
		],
		groups: [
			{ originX: 19, originY: 20.5, cellSize: 5, cells: [[0, 0, "coral"]] },
			{ originX: 19, originY: 29.5, cellSize: 5, cells: [[0, 0, "blue"]] },
			{ originX: 19, originY: 38.5, cellSize: 5, cells: [[0, 0, "yellow"]] },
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
	outlet: {
		wire: [
			`<rect x="12" y="16" width="25" height="32" rx="4"/>`,
			`<path d="M19 25V30M28 25V30"/>`,
			`<rect x="40" y="26" width="10" height="12" rx="2"/>`,
			`<path d="M38 32H40M50 32H53"/>`,
		],
		groups: [
			{ originX: 19.7, originY: 34, cellSize: 4.8, cells: [[0, 0, "blue"], [0, 1, "cyan"]] },
			{ originX: 41.7, originY: 31.2, cellSize: 3.6, cells: [[0, 0, "yellow"], [0, 1, "coral"]] },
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

/** The colors as custom properties, for a page or a file that follows light and dark. */
export const iconVars = (scheme: "light" | "dark"): string =>
	Object.entries(ICON_COLORS[scheme])
		.map(([name, color]) => `--icon-${name}:${color}`)
		.join(";");

export const ADAPTIVE_STYLE = `<style>:root{${iconVars("light")}}@media(prefers-color-scheme:dark){:root{${iconVars("dark")}}}</style>`;

function cellsXml(spec: IconGeometrySpec, color: (cell: CellColor) => string, indent = "  "): string[] {
	const cells = spec.groups.flatMap(({ originX, originY, cellSize, cells }) =>
		cells.map(([row, col, cell]) => {
			const at = `x="${fmtNum(originX + col * (cellSize + 1))}" y="${fmtNum(originY + row * (cellSize + 1))}"`;
			return `${indent}<rect ${at} width="${fmtNum(cellSize)}" height="${fmtNum(cellSize)}" rx="0.8" fill=${color(cell)}/>`;
		}),
	);
	return [...cells, ...(spec.polygons ?? []).map(([points, cell]) => `${indent}<polygon points="${points}" fill=${color(cell)}/>`)];
}

const specOf = (slug: string) => ICON_SPECS[slug] ?? ICON_SPECS[DEFAULT_ICON_SLUG]!;
const ROUND = `stroke-linecap="round" stroke-linejoin="round" fill="none"`;

/** An icon's insides: whole, on its tile (`0 0 64 64`), or for 24 pixels and less only the drawing (`8 8 48 48`). */
export function renderIconInner(slug: string, scheme: IconScheme = "adaptive", small = false): string {
	const color = (name: keyof IconColors) =>
		scheme === "adaptive" ? `"var(--icon-${name}, ${ICON_COLORS.light[name]})"` : `"${ICON_COLORS[scheme][name]}"`;
	const spec = specOf(slug);
	const tile = [
		`  <rect x="2" y="2" width="60" height="60" rx="14" fill=${color("tile")} stroke=${color("frame")} stroke-width="1.5"/>`,
		`  <path d="M10 13V10H13M54 13V10H51M10 51V54H13M54 51V54H51" stroke=${color("frame")} stroke-width="1.2" stroke-linecap="round"/>`,
	];
	return [
		...(small ? [] : tile),
		`  <g stroke=${color("wire")} stroke-width="${small ? 2.2 : 1.8}" ${ROUND}>`,
		...spec.wire.map((line) => `    ${line}`),
		"  </g>",
		...cellsXml(spec, color),
	].join("\n");
}

export const SVG_ROOT = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none">`;

export function renderIcon(slug: string, scheme: IconScheme = "adaptive"): string {
	return `${SVG_ROOT}\n${scheme === "adaptive" ? `  ${ADAPTIVE_STYLE}\n` : ""}${renderIconInner(slug, scheme)}\n</svg>\n`;
}

/** A React component that takes `size` (20 at first), or a width and a height. Its colors are the live theme's. */
export function renderPluginIconTsx(slug: string): string {
	const name = `${slug[0]!.toUpperCase()}${slug.slice(1)}Icon`;
	const spec = specOf(slug);
	const jsx = (xml: string) => xml.replace(/stroke-(\w)/g, (_, first: string) => `stroke${first.toUpperCase()}`).replaceAll("/>", " />");
	const used = CELLS.filter((cell) => cellsXml(spec, String).some((line) => line.includes(`fill=${cell}/`)));
	const constants = used.map((cell) => {
		const [token, percent] = CELL_TOKENS[cell];
		const [link, page] = [`var(--semantic-color-${token})`, "var(--semantic-color-background-canvas)"];
		const line = `const ${cell} = "${percent === 100 ? link : `color-mix(in oklab, ${link} ${percent}%, ${page})`}";`;
		// As `bun run format` breaks it past 120 columns.
		return line.length <= 120 ? line : line.replace(" = ", " =\n\t");
	});
	return `// Generated by \`bun run sync:icons\` (scripts/generate-icons.ts). Icon style by Rui Carmo (MIT).
import type { SVGProps } from "react";

export interface ${name}Props extends SVGProps<SVGSVGElement> {
	readonly size?: number | string;
}

// Colors of the theme in use, so they follow it by day and by night.
${constants.join("\n")}

export function ${name}({ size = 20, ...props }: ${name}Props) {
	const named = props["aria-label"] != null || props["aria-labelledby"] != null;
	const width = props.width ?? size;
	const small = Number.parseFloat(String(width)) <= 24;
	return (
		<svg
			{...props}
			xmlns="http://www.w3.org/2000/svg"
			viewBox={small ? "8 8 48 48" : "0 0 64 64"}
			width={width}
			height={props.height ?? size}
			fill="none"
			role={props.role ?? (named ? "img" : undefined)}
			aria-hidden={props["aria-hidden"] ?? (named ? undefined : true)}
			focusable={props.focusable ?? "false"}
			data-${slug}-icon=""
		>
			{small ? null : (
				<g fill="var(--semantic-color-background-surface)" stroke="var(--semantic-color-border-secondary)">
					<rect x="2" y="2" width="60" height="60" rx="14" strokeWidth="1.5" />
					<path d="M10 13V10H13M54 13V10H51M10 51V54H13M54 51V54H51" fill="none" strokeWidth="1.2" />
				</g>
			)}
			<g stroke="currentColor" strokeWidth={small ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
${spec.wire.map((line) => `\t\t\t\t${jsx(line)}`).join("\n")}
			</g>
${cellsXml(spec, (cell) => `{${cell}}`, "\t\t\t").map(jsx).join("\n")}
		</svg>
	);
}
`;
}

if (import.meta.main) {
	const root = resolve(import.meta.dir, "..");
	const icons = join(root, "assets", "icons");
	rmSync(icons, { recursive: true, force: true });
	for (const dir of ["", "light", "dark"]) mkdirSync(join(icons, dir), { recursive: true });
	for (const slug of [...ICON_ITEMS.map((item) => item.slug), DEFAULT_ICON_SLUG]) {
		writeFileSync(join(icons, `${slug}.svg`), renderIcon(slug));
		writeFileSync(join(icons, "light", `${slug}.svg`), renderIcon(slug, "light"));
		writeFileSync(join(icons, "dark", `${slug}.svg`), renderIcon(slug, "dark"));
	}
	writeFileSync(join(icons, "manifest.json"), `${JSON.stringify({ version: 4, colors: ICON_COLORS, icons: ICON_ITEMS }, null, 2)}\n`);
	const plugins = join(root, "plugins");
	for (const entry of readdirSync(plugins, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
		const dir = join(plugins, entry.name);
		writeFileSync(join(dir, "icon.svg"), renderIcon(entry.name));
		if (["icon.tsx", "web.tsx", "web.ts"].some((file) => existsSync(join(dir, file)))) {
			writeFileSync(join(dir, "icon.tsx"), renderPluginIconTsx(entry.name));
		}
	}
	console.log(`Wrote ${ICON_ITEMS.length} icons, each for light, dark and both.`);
}
