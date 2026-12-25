// A theme as Pi's colour tokens (Elanor's `--semantic-color-*`, the page's `/tokens.css`). A theme brings a palette and a
// few interface colours; the rest (hover and pressed steps, tinted fills, inverse) is derived here, so nothing of Pi's
// greys stays in a tinted page. Text is corrected to WCAG AA on every background Pi draws it on, by lightness alone; each
// correction is reported (`corrections`), and the palettes in `themes/` stay as they were copied.

import { alpha, contrast, hued, isGrey, lighter, mix, over, readable, tinge, worst } from "./color.ts";
import type { Appearance, ThemeData } from "./themes/theme.ts";

/** Contrast for text, and for what a control can't be told by without. */
export const TEXT = 4.5;
export const CONTROL = 3;

export const PREFIX = "--semantic-color-";

/** The sidebar's canvas: Pi has one canvas token for both, so `themes.module.css` puts this on the sidebar alone. */
export const SIDEBAR = "--ronsanzone-themes-sidebar";

/** A colour a theme brought that did not reach its contrast, and what is used instead. */
export type Correction = {
	readonly token: string;
	readonly from: string;
	readonly to: string;
	/** Its least contrast before and after, and what it must reach. */
	readonly before: number;
	readonly after: number;
	readonly needed: number;
};

/** The page's colours as custom properties, by full name. */
export type Tokens = Readonly<Record<string, string>>;

export type Mapped = {
	readonly tokens: Tokens;
	readonly corrections: readonly Correction[];
	/** Every text and control colour with the backgrounds it must stand out on and by how much (the tests' list). */
	readonly checks: readonly Check[];
};

export type Check = {
	readonly token: string;
	readonly color: string;
	readonly on: readonly string[];
	readonly needed: number;
};

/** Pi's own neutrals (graphite in `/tokens.css`), what a page without "Tint with theme" stands on. */
export const PI_NEUTRALS: Readonly<
	Record<Appearance, { background: string; foreground: string; surface: string; secondary: string; fill: string }>
> = {
	light: {
		background: "#fcfcfc",
		foreground: "#111111",
		surface: "#f9f9f9",
		secondary: "#5e5e5e",
		fill: "#eeeeee",
	},
	dark: {
		background: "#1b1b1b",
		foreground: "#f6f6f6",
		surface: "#161616",
		secondary: "#ababab",
		fill: "#2e2e2e",
	},
};

/** What the interface itself is made of: left Pi's own without "Tint with theme". */
const INTERFACE = [
	"background-canvas",
	"background-surface",
	"background-activity",
	"background-backdrop",
	"background-skeleton",
	"background-switch",
	"background-switch-knob",
	"background-fill-secondary",
	"background-fill-secondary-hover",
	"background-fill-secondary-active",
	"background-fill-ghost-neutral-hover",
	"background-fill-ghost-neutral-active",
	"background-fill-inverse",
	"background-fill-inverse-hover",
	"background-fill-inverse-active",
	"border-edge",
	"border-primary",
	"border-secondary",
	"text-primary",
	"text-secondary",
	"text-on-secondary-fill",
	"text-on-inverse-fill",
	"text-code",
	"text-code-comment",
	"text-code-punctuation",
	"text-code-variable",
];

/** Pi's statuses, the role of a theme each is, and the hue (OKLCH degrees) it gets in a theme all in greys. */
const STATUSES = [
	{ status: "negative", role: "danger", hue: 25 },
	{ status: "positive", role: "success", hue: 150 },
	{ status: "warning", role: "warning", hue: 80 },
	{ status: "information", role: "info", hue: 250 },
] as const;

/**
 * `theme` as tokens. With `tint`, the whole interface takes its colours; without, Pi keeps its own surfaces and text, and
 * only what carries colour (links, buttons, focus, status, code) is the theme's, corrected against Pi's surfaces.
 */
export function mapTheme(theme: ThemeData, tint: boolean): Mapped {
	const dark = theme.appearance === "dark";
	const { roles } = theme;
	const ansi = theme.ansi.split(" ");
	const own = PI_NEUTRALS[theme.appearance];
	const canvas = tint ? theme.background : own.background;
	const foreground = tint ? theme.foreground : own.foreground;
	const sidebar = tint ? roles.sidebar : own.background;
	// What floats is lighter than the page in the dark; on a light page a shadow lifts it, and a bar reads better darker.
	const surface = tint ? (dark ? roles.raised : roles.sidebar) : own.surface;

	const tokens: Record<string, string> = {};
	const corrections: Correction[] = [];
	const checks: Check[] = [];
	const put = (name: string, color: string) => {
		tokens[name] = color;
		return color;
	};
	/** Sets `name` to `color`, corrected until it reaches `needed` on every background of `on`. */
	const legible = (name: string, color: string, on: readonly string[], needed: number) => {
		const used = readable(color, on, needed);
		if (used !== color)
			corrections.push({
				token: name,
				from: color,
				to: used,
				before: worst(color, on),
				after: worst(used, on),
				needed,
			});
		checks.push({ token: name, color: used, on, needed });
		return put(name, used);
	};

	// The layers.
	put("background-canvas", canvas);
	put("background-surface", surface);
	const step = (share: number) => mix(canvas, foreground, share);
	const fill = put("background-fill-secondary", tint ? step(dark ? 0.1 : 0.06) : own.fill);
	const fillHover = put("background-fill-secondary-hover", step(dark ? 0.14 : 0.1));
	const fillActive = put("background-fill-secondary-active", step(dark ? 0.18 : 0.14));
	put("background-skeleton", step(0.14));
	put("background-activity", alpha(foreground, 0.05));
	put("background-backdrop", dark ? alpha("#000000", 0.5) : alpha(foreground, 0.2));
	const hover = put("background-fill-ghost-neutral-hover", alpha(foreground, 0.08));
	const active = put("background-fill-ghost-neutral-active", alpha(foreground, 0.14));
	const layers = [canvas, sidebar, surface];
	const rows = [...layers.map((layer) => over(hover, layer)), over(active, canvas), over(active, sidebar)];

	// The accent's own ghost fills, and each status's: a faint wash of its colour.
	const wash = (name: string, color: string) => {
		put(`background-fill-ghost${name}-hover`, alpha(color, 0.1));
		return put(`background-fill-ghost${name}-active`, alpha(color, 0.18));
	};
	const accentWash = over(wash("", roles.accentSolid), canvas);

	// Status fills, deep enough to tell a diff's added lines from its removed ones, and their steps.
	const statuses = STATUSES.map(({ status, role, hue }) => {
		const text = roles[role];
		const color = roles[`${role}Solid`];
		// A theme all in greys has no hue to tell a failure from a success by: it gets a muted one.
		return isGrey(roles.dangerSolid)
			? { status, text: hued(text, hue, 0.09), color: hued(color, hue, 0.09) }
			: { status, text, color };
	});
	const container = (color: string, more: number) =>
		tinge(canvas, color, (dark ? 0.17 : 0.09) + more, (dark ? 0.056 : 0.042) + more / 4);
	const tinted = statuses.map(({ status, color }) => put(`background-fill-secondary-${status}`, container(color, 0)));

	// Text.
	// A diff marks the words that changed in its lines with the pressed step of their fill.
	const words = statuses.slice(0, 2).map(({ color }) => container(color, 0.1));
	const everywhere = [...layers, fill, ...rows, ...tinted];
	const primary = legible(
		"text-primary",
		foreground,
		[...everywhere, ...words, fillHover, fillActive, accentWash],
		TEXT,
	);
	const secondary = legible(
		"text-secondary",
		tint ? roles.secondary : own.secondary,
		[...everywhere, accentWash],
		TEXT,
	);
	legible("text-on-secondary-fill", mix(primary, canvas, 0.12), [fill, fillHover, fillActive], TEXT);
	legible("text-link", roles.accent, [...layers, fill, ...rows, accentWash], TEXT);

	// Edges. A hairline only divides; `border-primary` outlines checkboxes and radios, so it must be seen.
	put("border-edge", alpha(foreground, 0.14));
	put("border-secondary", readable(tint ? roles.strokeSubtle : own.fill, [canvas, sidebar], 1.25));
	legible("border-primary", tint ? roles.tertiary : own.secondary, layers, CONTROL);

	// Filled controls: one text colour stands on all of them, so the fills adapt to it.
	const on = put("text-on-primary-fill", roles.accentOnSolid);
	const onIsDark = contrast(on, "#ffffff") > contrast(on, "#000000");
	const solid = (name: string, color: string) => {
		const base = legible(`background-fill-primary${name}`, color, [on], TEXT);
		// Away from the text, so contrast only grows.
		const toward = onIsDark ? 1 : -1;
		put(`background-fill-primary${name}-hover`, lighter(base, toward * 0.035));
		put(`background-fill-primary${name}-active`, lighter(base, toward * 0.07));
	};
	solid("", roles.accentSolid);
	solid("-neutral", tint ? roles.secondary : own.secondary);

	for (const [at, { status, text, color }] of statuses.entries()) {
		const washed = over(wash(`-${status}`, color), canvas);
		const resting = tinted[at]!;
		const containerHover = container(color, 0.05);
		const containerActive = container(color, 0.1);
		put(`background-fill-secondary-${status}-hover`, containerHover);
		put(`background-fill-secondary-${status}-active`, containerActive);
		solid(`-${status}`, color);
		legible(`text-${status}`, text, [...layers, fill, ...rows, washed, resting], TEXT);
		legible(`text-on-secondary-fill-${status}`, text, [resting, containerHover, containerActive], TEXT);
		legible(`border-${status}`, color, [canvas, surface], CONTROL);
		if (status !== "information") legible(`focus-ring-${status}`, color, [...layers, fill], CONTROL);
	}

	// What is chosen: checkboxes, radios, switches, sliders.
	const mark = put("icon-on-selected-fill", dark ? canvas : "#ffffff");
	const knob = put("background-switch-knob", mark);
	const chosen = legible("background-fill-selected", roles.accentSolid, [canvas, surface, mark], CONTROL);
	put("background-fill-selected-hover", lighter(chosen, dark ? 0.035 : -0.035));
	put("background-fill-selected-active", lighter(chosen, dark ? 0.07 : -0.07));
	legible("background-switch", tint ? roles.tertiary : own.secondary, [canvas, surface, knob], CONTROL);

	// Focus: the ring, and the halo some controls show alone, so it too has to be seen.
	const ring = legible("focus-ring", roles.accentSolid, [...layers, fill], CONTROL);
	const halo = (color: string) => {
		let opacity = 0.5;
		while (
			opacity < 1 &&
			[canvas, sidebar].some((under) => contrast(over(alpha(color, opacity), under), under) < CONTROL)
		)
			opacity += 0.05;
		return alpha(color, Math.min(1, opacity));
	};
	put("focus-halo", halo(ring));
	put("focus-halo-negative", halo(tokens["focus-ring-negative"]!));

	// The opposite of the page.
	const inverse = put("background-fill-inverse", foreground);
	put("background-fill-inverse-hover", mix(inverse, canvas, 0.08));
	const inverseActive = put("background-fill-inverse-active", mix(inverse, canvas, 0.16));
	legible("text-on-inverse-fill", canvas, [inverse, inverseActive], TEXT);

	// Code, on the page, in a block and on a diff's lines.
	const codeOn = [canvas, surface, fill, ...tinted, ...words];
	const [, red, green, yellow, blue, magenta, cyan] = ansi as [string, ...string[]];
	put("text-code", primary);
	put("text-code-variable", primary);
	legible("text-code-comment", tint ? roles.tertiary : own.secondary, codeOn, TEXT);
	legible("text-code-punctuation", secondary, codeOn, TEXT);
	legible("text-code-keyword", magenta!, codeOn, TEXT);
	legible("text-code-function", blue!, codeOn, TEXT);
	legible("text-code-string", green!, codeOn, TEXT);
	legible("text-code-number", yellow!, codeOn, TEXT);
	legible("text-code-type", cyan!, codeOn, TEXT);

	// People in a conversation, and charts: the terminal's colours, the bright ones for more.
	for (const [at, color] of [blue, red, green, magenta, cyan, yellow].entries())
		legible(`text-message-sender-${at + 1}`, color!, [canvas, fill], TEXT);
	for (const [at, color] of [4, 5, 6, 2, 3, 1, 12, 13, 14, 10].entries())
		legible(`background-fill-data-viz-${(at + 1) * 100}`, ansi[color]!, [canvas, surface], CONTROL);

	const kept = Object.entries(tokens).filter(([name]) => tint || !INTERFACE.includes(name));
	const isKept = new Set(kept.map(([name]) => name));
	return {
		tokens: Object.fromEntries([
			...kept.map(([name, color]) => [PREFIX + name, color]),
			...(tint ? [[SIDEBAR, sidebar]] : []),
		]),
		corrections: corrections.filter(({ token }) => isKept.has(token)),
		checks: checks.filter(({ token }) => isKept.has(token)),
	};
}
