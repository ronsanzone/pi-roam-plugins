// What the page looks like now: the person's choice, or a theme being tried on. `ThemeHold` draws it for the page's life;
// the settings and the switcher read it with `useLook` and try themes on with `tryOn`.

import type { Context, JsonValue, Preference } from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { type Choice, keep, keptChoice } from "./first-paint.ts";
import { paint, tokensOf, unpaint } from "./page-colors.ts";
import {
	DarkTheme,
	LightTheme,
	Look as LookPreference,
	Papers as PapersPreference,
	TextWidth,
	TintInterface,
} from "./preferences.ts";
import { DEFAULT_SKIN, isSkin, type Skin, wear } from "./skins.ts";
import "./skins.module.css";
import { type Appearance, isPair, type ThemeData, themeOf, themesOf, type Wearable } from "./themes/catalogue.ts";
import { laidOn, type Paper, type Papers } from "./themes/papers.ts";
import { DEFAULT_WIDTH, isWidth, setPageWidth, type Width } from "./widths.ts";
import { Yohaku } from "./yohaku.tsx";

/**
 * What is shown ahead of the preferences: `tried` until it is let go, `chosen` from the pick
 * until the preference says the same, so the old theme never shows between the two.
 */
type Chosen = Partial<Pick<Choice, Appearance | "papers">>;
type Ahead = { readonly tried?: ThemeData; readonly chosen: Chosen };

let ahead: Ahead = { chosen: {} };
const listeners = new Set<() => void>();

function setAhead(next: Ahead): void {
	ahead = next;
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

const useAhead = () => useSyncExternalStore(subscribe, () => ahead);

/** Shows `theme` on the page while its appearance does, until another is tried or none (`undefined`). */
export function tryOn(theme: ThemeData | undefined): void {
	if (ahead.tried !== theme) setAhead({ ...ahead, tried: theme });
}

function choosing(chosen: { readonly [Key in keyof Chosen]: Chosen[Key] | undefined }): void {
	const next = { ...ahead.chosen, ...chosen };
	setAhead({ ...ahead, chosen: Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) });
}

/** The theme of `appearance` as `choice` has it, on its paper. */
export const dressed = (choice: Pick<Choice, Appearance | "papers">, appearance: Appearance): ThemeData =>
	laidOn(themeOf(choice[appearance]), choice.papers);

const same = (one: Papers, other: Papers) => JSON.stringify(one) === JSON.stringify(other);

const DARK = "(prefers-color-scheme: dark)";

function watchDevice(changed: () => void): () => void {
	const query = matchMedia(DARK);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
}

/** The appearance the page shows in `mode`. */
function useShown(mode: Choice["mode"]): Appearance {
	const dark = useSyncExternalStore(watchDevice, () => matchMedia(DARK).matches);
	return mode === "system" ? (dark ? "dark" : "light") : mode;
}

const CURRENT = ["current"] as const;

/** The person's value of `preference`; `undefined` until it is known, and while its provider is away. */
function useLive<T extends JsonValue>(preference: Preference<T>): T | undefined {
	const hold = useHeld(MyPreferences, { key: preference.name }, CURRENT);
	return hold.kind === "ready" ? readPreferenceValue(preference, hold.held.data.current) : undefined;
}

/** The choice this browser kept, or `undefined` for none, or one naming a theme no longer here. */
function remembered(): Choice | undefined {
	const { mode, light, dark, papers, tint, skin, width } = keptChoice() ?? {};
	const known = (appearance: Appearance, id: unknown) => themesOf[appearance].some((theme) => theme.id === id);
	if (mode !== "system" && mode !== "light" && mode !== "dark") return undefined;
	if (!known("light", light) || !known("dark", dark)) return undefined;
	// A choice kept before there were looks, widths or papers, or naming one no longer here: as it comes.
	return {
		mode,
		light: light!,
		dark: dark!,
		papers: typeof papers === "object" && papers !== null ? papers : {},
		tint: tint !== false,
		skin: isSkin(skin) ? skin : DEFAULT_SKIN,
		width: isWidth(width) ? width : DEFAULT_WIDTH,
	};
}

/** Draws the page in the person's theme for as long as the plugin is on; its end gives Pi's own look back. */
export function ThemeHold() {
	const mode = useLive(Theme);
	const light = useLive(LightTheme);
	const dark = useLive(DarkTheme);
	const papers = useLive(PapersPreference);
	const tint = useLive(TintInterface);
	const skin = useLive(LookPreference);
	const width = useLive(TextWidth);
	// Until the preferences answer, and while the connection is away: what the head script drew already.
	const [last, setLast] = useState(remembered);
	if (
		mode !== undefined &&
		light !== undefined &&
		dark !== undefined &&
		papers !== undefined &&
		tint !== undefined &&
		skin !== undefined &&
		width !== undefined &&
		(last?.mode !== mode ||
			last.light !== light ||
			last.dark !== dark ||
			!same(last.papers, papers) ||
			last.tint !== tint ||
			last.skin !== skin ||
			last.width !== width)
	)
		setLast({ mode, light, dark, papers, tint, skin, width });
	const { tried, chosen } = useAhead();
	const shown = useShown(last?.mode ?? "system");

	useLayoutEffect(() => unpaint, []);
	useLayoutEffect(() => {
		if (last === undefined) return;
		const theme = tried?.appearance === shown ? tried : dressed({ ...last, ...chosen }, shown);
		paint(theme, last.tint);
	}, [last, tried, chosen, shown]);
	const worn = last?.skin;
	useLayoutEffect(() => {
		if (worn !== undefined) wear(worn);
	}, [worn]);
	const pageWidth = last?.width;
	useLayoutEffect(() => {
		if (pageWidth !== undefined) setPageWidth(pageWidth);
	}, [pageWidth]);
	useLayoutEffect(() => {
		if (last === undefined) return;
		keep({
			choice: last,
			tokens: {
				light: tokensOf(dressed(last, "light"), last.tint),
				dark: tokensOf(dressed(last, "dark"), last.tint),
			},
		});
	}, [last]);
	useLayoutEffect(() => {
		if (chosen.light !== undefined && chosen.light === light) choosing({ light: undefined });
		if (chosen.dark !== undefined && chosen.dark === dark) choosing({ dark: undefined });
		if (chosen.papers !== undefined && papers !== undefined && same(chosen.papers, papers))
			choosing({ papers: undefined });
	}, [chosen, light, dark, papers]);
	return worn === "yohaku" ? <Yohaku /> : null;
}

/** The person's choice, what shows, and how to change it. Each change rejects where it could not be saved. */
export type Look = Choice & {
	/** The appearance the page shows now. */
	readonly shown: Appearance;
	readonly setMode: (mode: Choice["mode"], ctx: Context) => Promise<void>;
	readonly setTint: (tint: boolean, ctx: Context) => Promise<void>;
	readonly setSkin: (skin: Skin, ctx: Context) => Promise<void>;
	readonly setWidth: (width: Width, ctx: Context) => Promise<void>;
	/** Makes a theme the one of its appearance, or a pair's two sides those of both. */
	readonly choose: (one: Wearable, ctx: Context) => Promise<void>;
	/** Puts the light theme worn on `paper`; the others keep theirs. */
	readonly setPaper: (paper: Paper, ctx: Context) => Promise<void>;
};

/** Whether `one` is what the person has on: a pair, when both its sides are. */
export const wears = (look: Choice, one: Wearable): boolean =>
	isPair(one) ? look.light === one.light.id && look.dark === one.dark.id : look[one.appearance] === one.id;

export function useLook(): Look {
	const [mode, setMode] = usePreference(Theme);
	const [light, setLight] = usePreference(LightTheme);
	const [dark, setDark] = usePreference(DarkTheme);
	const [papers, savePapers] = usePreference(PapersPreference);
	const [tint, setTint] = usePreference(TintInterface);
	const [skin, setSkin] = usePreference(LookPreference);
	const [width, setWidth] = usePreference(TextWidth);
	const { chosen } = useAhead();
	const choose = useCallback(
		async (one: Wearable, ctx: Context) => {
			const themes = isPair(one) ? [one.light, one.dark] : [one];
			await Promise.all(
				themes.map(async ({ appearance, id }) => {
					choosing({ [appearance]: id });
					try {
						await (appearance === "light" ? setLight : setDark)(id, ctx);
					} catch (error) {
						choosing({ [appearance]: undefined });
						throw error;
					}
				}),
			);
		},
		[setLight, setDark],
	);
	const worn = { light: chosen.light ?? light, dark: chosen.dark ?? dark, papers: chosen.papers ?? papers };
	const setPaper = async (paper: Paper, ctx: Context) => {
		const next = { ...worn.papers, [worn.light]: paper };
		choosing({ papers: next });
		try {
			await savePapers(next, ctx);
		} catch (error) {
			choosing({ papers: undefined });
			throw error;
		}
	};
	return {
		mode,
		...worn,
		tint,
		skin,
		width,
		shown: useShown(mode),
		setMode,
		setTint,
		setSkin,
		setWidth,
		choose,
		setPaper,
	};
}
