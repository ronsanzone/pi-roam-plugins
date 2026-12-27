// Every theme as Pi's tokens: the names are the installed page's, nothing is left out unsaid, and what a person reads or
// must see stands out where Pi draws it. The pairs here are written apart from the mapping's own lists.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { it } from "node:test";
import { contrast, distance, over } from "../color.ts";
import { COLOR_NAMES, type ColorName, colorOf, isUnused, withColor } from "../colors.ts";
import { DEFAULT_PAIR, THEMES, themeOf, themesOf, WEARABLES, wearableOf } from "../themes/catalogue.ts";
import { onPaper, papersFor } from "../themes/papers.ts";
import { mapTheme, PI_NEUTRALS, PREFIX, SIDEBAR } from "../tokens.ts";

/** `/tokens.css` as the installed Pi Roam serves it. */
const css = readFileSync(
	createRequire(import.meta.resolve("@earendil-works/pi-roam/v1")).resolve("@earendil-works/design-tokens/pi.css"),
	"utf8",
);

/** Tokens left as Pi has them: its logos, and what lies on pictures, whatever the page around them. */
const LEFT = /^(logo-|background-(media|scrim)|text-on-media$)/;

/** Every semantic colour's value by name, as the light page declares it first. */
const declared = new Map<string, string>();
for (const [, name, value] of css.matchAll(/--semantic-color-([\w-]+):\s*([^;]+);/g))
	if (!declared.has(name!)) declared.set(name!, value!);

/** A draft a person could make: all in greys, its hairlines too faint. */
const GREY = COLOR_NAMES.reduce(
	(theme, name) =>
		/^(danger|success|warning|info|accent$)/.test(name)
			? withColor(theme, name, "#404040")
			: name === "strokeSubtle"
				? withColor(theme, name, "#dedede")
				: theme,
	{ ...themeOf("yuki-akari-light"), id: "grey" },
);

/** The light themes on every paper but their own. */
const SHEETS = themesOf.light.flatMap((theme) =>
	papersFor(theme)
		.filter((paper) => paper !== "own")
		.map((paper) => ({ ...onPaper(theme, paper), id: `${theme.id} on ${paper}` })),
);

const both = [...THEMES, ...SHEETS, GREY].flatMap((theme) =>
	[true, false].map((tint) => ({ theme, tint, ...mapTheme(theme, tint) })),
);

it("ships two pairs and Waffle Cat, Yuki-akari the default", () => {
	assert.deepEqual(
		WEARABLES.map(({ id }) => id),
		["yuki-akari", "yama-budo", "waffle-cat"],
	);
	assert.equal(new Set([...WEARABLES, ...THEMES].map(({ id }) => id)).size, 7);
	assert.equal(DEFAULT_PAIR.id, "yuki-akari");
	assert.equal(wearableOf("yama-budo-dark")?.id, "yama-budo");
	assert.equal(wearableOf("no-such-theme"), undefined);
	for (const theme of THEMES) {
		assert.equal(theme.ansi.split(" ").length, 16, theme.id);
		const { ansi, roles, id: _id, name: _name, appearance: _appearance, ...palette } = theme;
		for (const color of [...ansi.split(" "), ...Object.values(roles), ...Object.values(palette)])
			assert.match(color, /^#[0-9a-f]{6}$/, theme.id);
	}
});

it("sets only tokens the page has, and every one but Pi's logos and what lies on pictures", () => {
	assert.ok(declared.size > 150, "the page's tokens were read");
	const { tokens } = mapTheme(themeOf("yuki-akari-dark"), true);
	const names = Object.keys(tokens).filter((name) => name !== SIDEBAR);
	assert.deepEqual(
		names.filter((name) => !declared.has(name.slice(PREFIX.length))),
		[],
		"tokens the page doesn't have",
	);
	// A token that is another semantic colour, or nothing at all, follows by itself.
	const follows = (value: string) =>
		value.startsWith(`var(${PREFIX}`) || value === "var(--primitive-color-transparent)";
	assert.deepEqual(
		[...declared].filter(([name, value]) => !(PREFIX + name in tokens) && !LEFT.test(name) && !follows(value)),
		[],
		"tokens left in Pi's own colours",
	);
	for (const each of both)
		assert.ok(Object.keys(each.tokens).every((name) => name === SIDEBAR || names.includes(name)));
});

it("uses only colours a terminal can read", () => {
	for (const { theme, tokens } of both)
		for (const [name, color] of Object.entries(tokens))
			assert.match(color, /^#[0-9a-f]{6}([0-9a-f]{2})?$/, `${theme.id} ${name}`);
});

it("knows contrast", () => {
	assert.equal(contrast("#000000", "#ffffff"), 21);
	assert.equal(contrast("#767676", "#ffffff").toFixed(2), "4.54");
	assert.equal(over("#ffffff80", "#000000"), "#808080");
});

it("starts an untinted page from Pi's own greys", () => {
	const lightness = (name: string) =>
		Number(css.match(new RegExp(`--primitive-color-${name}: oklch\\(([\\d.]+)%`))![1]);
	const grey = (name: string) => {
		const linear = (lightness(name) / 100) ** 3;
		const value = Math.round((linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055) * 255);
		return `#${value.toString(16).padStart(2, "0").repeat(3)}`;
	};
	const of = (dark: boolean) => {
		const from = dark ? css.slice(css.indexOf('[data-color-scheme="dark"] {')) : css;
		const read = (token: string) =>
			grey(from.match(new RegExp(`${PREFIX}${token}: var\\(--primitive-color-([\\w-]+)\\)`))![1]!);
		return {
			background: read("background-canvas"),
			foreground: read("text-primary"),
			surface: read("background-surface"),
			secondary: read("text-secondary"),
			fill: read("background-fill-secondary"),
		};
	};
	assert.deepEqual(PI_NEUTRALS, { light: of(false), dark: of(true) });
});

it("keeps text and controls readable in every theme, tinted or not", () => {
	const failures: string[] = [];
	for (const { theme, tint, tokens } of both) {
		const own = PI_NEUTRALS[theme.appearance];
		const neutral: Record<string, string> = {
			"background-canvas": own.background,
			"background-surface": own.surface,
			"background-fill-secondary": own.fill,
			"text-primary": own.foreground,
			"text-secondary": own.secondary,
			"background-fill-ghost-neutral-hover": `${own.foreground}14`,
			"background-fill-ghost-neutral-active": `${own.foreground}24`,
		};
		const get = (name: string) => {
			const color = tokens[PREFIX + name] ?? neutral[name];
			assert.ok(color !== undefined, name);
			return color;
		};
		const canvas = get("background-canvas");
		const sidebar = tokens[SIDEBAR] ?? canvas;
		const surface = get("background-surface");
		const fill = get("background-fill-secondary");
		const layers = [canvas, sidebar, surface, fill];
		const hovered = [canvas, sidebar, surface].map((under) =>
			over(get("background-fill-ghost-neutral-hover"), under),
		);
		const selected = [canvas, sidebar].map((under) => over(get("background-fill-ghost-neutral-active"), under));
		const statuses = ["negative", "positive", "warning", "information"];
		const diff = statuses.map((status) => get(`background-fill-secondary-${status}`));
		const words = [
			get("background-fill-secondary-negative-active"),
			get("background-fill-secondary-positive-active"),
		];
		const need = (name: string, on: readonly string[], ratio: number, color = get(name)) => {
			for (const background of on) {
				const has = contrast(color, background);
				if (has < ratio)
					failures.push(`${theme.id}${tint ? "" : " untinted"}: ${name} on ${background}: ${has.toFixed(2)}`);
			}
		};
		if (tint) {
			need("text-primary", [...layers, ...hovered, ...selected, ...diff, ...words], 4.5);
			need("text-secondary", [...layers, ...hovered, ...selected, ...diff], 4.5);
			need("text-on-secondary-fill", [fill, get("background-fill-secondary-active")], 4.5);
			need("text-on-inverse-fill", [get("background-fill-inverse"), get("background-fill-inverse-active")], 4.5);
			need("border-primary", [canvas, sidebar, surface], 3);
			need("background-switch", [canvas, surface, get("background-switch-knob")], 3);
			for (const name of ["", "-comment", "-punctuation", "-variable"])
				need(`text-code${name}`, [canvas, fill, ...diff, ...words], 4.5);
		}
		need("text-link", [...layers, ...hovered, ...selected], 4.5);
		for (const name of ["keyword", "function", "string", "number", "type"])
			need(`text-code-${name}`, [canvas, fill, ...diff, ...words], 4.5);
		for (const kind of ["", "-neutral", ...statuses.map((status) => `-${status}`)])
			for (const step of ["", "-hover", "-active"])
				need("text-on-primary-fill", [get(`background-fill-primary${kind}${step}`)], 4.5);
		for (const status of statuses) {
			need(`text-${status}`, [...layers, ...hovered], 4.5);
			for (const step of ["", "-hover", "-active"])
				need(`text-on-secondary-fill-${status}`, [get(`background-fill-secondary-${status}${step}`)], 4.5);
			need(`border-${status}`, [canvas, surface], 3);
		}
		for (let sender = 1; sender <= 6; sender++) need(`text-message-sender-${sender}`, [canvas, fill], 4.5);
		need("focus-ring", layers, 3);
		for (const under of [canvas, sidebar]) need("focus-halo", [under], 3, over(get("focus-halo"), under));
		for (const step of ["", "-hover", "-active"])
			need(
				"icon-on-selected-fill",
				[get(`background-fill-selected${step}`)],
				3,
				tint ? undefined : get("icon-on-selected-fill"),
			);
		need("background-fill-selected", [canvas, surface], 3);
	}
	assert.deepEqual(failures, []);
});

it("keeps statuses, a diff's lines and the page's layers apart", () => {
	const failures: string[] = [];
	for (const { theme, tint, tokens } of both) {
		const get = (name: string) => tokens[PREFIX + name]!;
		const apart = (what: string, one: string, other: string, least: number) => {
			const has = distance(one, other);
			if (has < least) failures.push(`${theme.id}${tint ? "" : " untinted"}: ${what}: ${has.toFixed(3)}`);
		};
		const statuses = ["negative", "positive", "warning", "information"];
		for (const [at, one] of statuses.entries())
			for (const other of statuses.slice(at + 1))
				apart(`${one} and ${other}`, get(`text-${one}`), get(`text-${other}`), 0.05);
		apart(
			"added and removed lines",
			get("background-fill-secondary-positive"),
			get("background-fill-secondary-negative"),
			0.05,
		);
		if (!tint) continue;
		apart("page and sidebar", get("background-canvas"), tokens[SIDEBAR]!, 0.015);
		apart("page and menus", get("background-canvas"), get("background-surface"), 0.02);
		apart("page and fields", get("background-canvas"), get("background-fill-secondary"), 0.02);
		apart("text and supporting text", get("text-primary"), get("text-secondary"), 0.08);
	}
	assert.deepEqual(failures, []);
});

it("reads and changes each of a theme's 38 colours by its name", () => {
	const theme = themeOf("waffle-cat");
	assert.equal(new Set(COLOR_NAMES).size, 38);
	for (const name of COLOR_NAMES) {
		const changed = withColor(theme, name, "#123456");
		assert.equal(colorOf(changed, name), "#123456", name);
		assert.deepEqual(withColor(changed, name, colorOf(theme, name)), theme, name);
	}
});

it("names as unused exactly the colours that change nothing on the page", () => {
	for (const id of ["waffle-cat", "yuki-akari-light"]) {
		const theme = themeOf(id);
		const drawn = JSON.stringify(mapTheme(theme, true).tokens);
		for (const name of COLOR_NAMES)
			assert.equal(
				JSON.stringify(mapTheme(withColor(theme, name, "#8040c0"), true).tokens) === drawn,
				isUnused(name, theme),
				`${id} ${name}`,
			);
	}
});

it("says where each colour is drawn, and why in another than the theme's", () => {
	const usesOf = (id: string, source: ColorName) =>
		mapTheme(id === "grey" ? GREY : themeOf(id), true)
			.uses.filter((use) => use.source === source)
			.map(({ token, color, why }) => [token, color, why?.kind === "contrast" ? why.on.name : why?.kind]);
	assert.deepEqual(usesOf("waffle-cat", "accent"), [["text-link", "#e79a4b", "pagePressed"]]);
	assert.deepEqual(usesOf("waffle-cat", "background")[0], ["background-canvas", "#292025", undefined]);
	assert.deepEqual(usesOf("waffle-cat", "sidebar"), [["sidebar", "#1f181c", undefined]]);
	// Hairlines too faint as they come: that is said too.
	assert.deepEqual(usesOf("grey", "strokeSubtle"), [["border-secondary", "#c8c8c8", "sidebar"]]);
	assert.equal(usesOf("grey", "danger")[0]?.[2], "hue");
	for (const theme of [...THEMES, GREY])
		for (const { token, source, color, why } of mapTheme(theme, true).uses) {
			assert.equal(color !== colorOf(theme, source), why !== undefined, `${theme.id} ${token}`);
			if (why?.kind !== "contrast") continue;
			assert.equal(contrast(colorOf(theme, source), why.on.color), why.has, `${theme.id} ${token}`);
			assert.ok(why.has < why.needs, `${theme.id} ${token}`);
		}
});

it("lays a light theme on another paper, its inks and lines kept, and leaves a dark one alone", () => {
	const theme = themeOf("yama-budo-light");
	assert.deepEqual(papersFor(theme), ["own", "cotton", "ivory", "cream", "linen", "rose"]);
	const cream = onPaper(theme, "cream");
	assert.deepEqual(cream, { ...theme, background: "#edead9", roles: { ...theme.roles, sidebar: "#e1ddc6" } });
	assert.equal(onPaper(theme, "cream"), cream);
	assert.equal(onPaper(themeOf("waffle-cat"), "cream"), themeOf("waffle-cat"));
});
