// Colour arithmetic for the token mapping: mixing and lightness steps in OKLab, contrast as WCAG 2 has it. Colours are
// `#rrggbb`, or `#rrggbbaa` for a translucent one.

type Triple = readonly [number, number, number];

const byte = (value: number) =>
	Math.max(0, Math.min(255, Math.round(value)))
		.toString(16)
		.padStart(2, "0");

const channels = (hex: string): Triple => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as never;

const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toGamma = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/** `hex` as OKLab. */
export function oklab(hex: string): Triple {
	const [r, g, b] = channels(hex).map((value) => toLinear(value / 255)) as never as Triple;
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
	];
}

function linearOf([lightness, a, b]: Triple): Triple {
	const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
	];
}

/** The nearest sRGB colour at this lightness and hue: chroma gives way, never the hue. */
function hexOf([lightness, a, b]: Triple): string {
	const l = Math.max(0, Math.min(1, lightness));
	let kept = 1;
	let linear = linearOf([l, a, b]);
	while (kept > 0 && linear.some((value) => value < -0.0005 || value > 1.0005)) {
		kept = Math.max(0, kept - 0.02);
		linear = linearOf([l, a * kept, b * kept]);
	}
	return `#${linear.map((value) => byte(toGamma(Math.max(0, Math.min(1, value))) * 255)).join("")}`;
}

/** From `from` toward `to` by `share` (0 to 1). */
export function mix(from: string, to: string, share: number): string {
	const a = oklab(from);
	const b = oklab(to);
	return hexOf(a.map((value, at) => value + (b[at]! - value) * share) as never);
}

/** `hex` with its OKLab lightness changed by `by`. */
export function lighter(hex: string, by: number): string {
	const [lightness, a, b] = oklab(hex);
	return hexOf([lightness + by, a, b]);
}

const chromaOf = ([, a, b]: Triple) => Math.hypot(a, b);

/** Whether `hex` is as good as grey. */
export const isGrey = (hex: string): boolean => chromaOf(oklab(hex)) < 0.02;

/**
 * `base` stepped by `share` toward `color`'s lightness, in `color`'s hue at no more than `chroma`: a tinted fill whose hue
 * holds on any page. Plain mixing turns a green on a brown page to mud.
 */
export function tinge(base: string, color: string, share: number, chroma: number): string {
	const from = oklab(base);
	const to = oklab(color);
	const scale = Math.min(1, chroma / Math.max(chromaOf(to), 0.0001));
	return hexOf([from[0] + (to[0] - from[0]) * share, to[1] * scale, to[2] * scale]);
}

/** `hex`'s lightness in another hue (degrees), at `chroma`. */
export function hued(hex: string, hue: number, chroma: number): string {
	const angle = (hue * Math.PI) / 180;
	return hexOf([oklab(hex)[0], Math.cos(angle) * chroma, Math.sin(angle) * chroma]);
}

export const alpha = (hex: string, opacity: number): string => `${hex}${byte(opacity * 255)}`;

/** Translucent `top` as it looks on opaque `under` (blended as browsers do, in gamma-encoded sRGB). */
export function over(top: string, under: string): string {
	if (top.length === 7) return top;
	const opacity = Number.parseInt(top.slice(7), 16) / 255;
	const below = channels(under);
	return `#${channels(top)
		.map((value, at) => byte(value * opacity + below[at]! * (1 - opacity)))
		.join("")}`;
}

function luminance(hex: string): number {
	const [r, g, b] = channels(hex).map((value) => toLinear(value / 255)) as never as Triple;
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast of two opaque colours, 1 to 21. */
export function contrast(one: string, other: string): number {
	const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number];
	return (high + 0.05) / (low + 0.05);
}

/** The least contrast of `color` on any of `backgrounds`. */
export const worst = (color: string, backgrounds: readonly string[]): number =>
	Math.min(...backgrounds.map((background) => contrast(color, background)));

/** How far apart two colours look (OKLab distance; about 0.02 is just noticeable). */
export function distance(one: string, other: string): number {
	const a = oklab(one);
	return Math.hypot(...oklab(other).map((value, at) => value - a[at]!));
}

/**
 * `color` as it is where it reaches `ratio` on every background, else the smallest change of lightness that does, its hue
 * kept. The backgrounds of one page lie on one side, so such a change exists; where none does, the better of black and
 * white.
 */
export function readable(color: string, backgrounds: readonly string[], ratio: number): string {
	if (worst(color, backgrounds) >= ratio) return color;
	for (let step = 0.004; step <= 1; step += 0.004)
		for (const by of [step, -step]) {
			const moved = lighter(color, by);
			if (worst(moved, backgrounds) >= ratio) return moved;
		}
	return worst("#000000", backgrounds) > worst("#ffffff", backgrounds) ? "#000000" : "#ffffff";
}
