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
import { DarkTheme, LightTheme, Look as LookPreference, TintInterface } from "./preferences.ts";
import { DEFAULT_SKIN, isSkin, type Skin, wear } from "./skins.ts";
import "./skins.module.css";
import { type Appearance, isPair, type ThemeData, themeOf, themesOf, type Wearable } from "./themes/catalogue.ts";
import { Yohaku } from "./yohaku.tsx";

/**
 * Themes shown ahead of the preferences, one per appearance at most: `tried` until it is let go, `chosen` from the pick
 * until the preference says the same, so the old theme never shows between the two.
 */
type Ahead = { readonly tried?: ThemeData; readonly chosen: Partial<Record<Appearance, string>> };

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

function choosing(appearance: Appearance, id: string | undefined): void {
	setAhead({ ...ahead, chosen: { ...ahead.chosen, [appearance]: id } });
}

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
	const { mode, light, dark, tint, skin } = keptChoice() ?? {};
	const known = (appearance: Appearance, id: unknown) => themesOf[appearance].some((theme) => theme.id === id);
	if (mode !== "system" && mode !== "light" && mode !== "dark") return undefined;
	if (!known("light", light) || !known("dark", dark)) return undefined;
	// A choice kept before there were looks, or naming one no longer here: Pi's own.
	return { mode, light: light!, dark: dark!, tint: tint !== false, skin: isSkin(skin) ? skin : DEFAULT_SKIN };
}

/** Draws the page in the person's theme for as long as the plugin is on; its end gives Pi's own look back. */
export function ThemeHold() {
	const mode = useLive(Theme);
	const light = useLive(LightTheme);
	const dark = useLive(DarkTheme);
	const tint = useLive(TintInterface);
	const skin = useLive(LookPreference);
	// Until the preferences answer, and while the connection is away: what the head script drew already.
	const [last, setLast] = useState(remembered);
	if (
		mode !== undefined &&
		light !== undefined &&
		dark !== undefined &&
		tint !== undefined &&
		skin !== undefined &&
		(last?.mode !== mode || last.light !== light || last.dark !== dark || last.tint !== tint || last.skin !== skin)
	)
		setLast({ mode, light, dark, tint, skin });
	const { tried, chosen } = useAhead();
	const shown = useShown(last?.mode ?? "system");

	useLayoutEffect(() => unpaint, []);
	useLayoutEffect(() => {
		if (last === undefined) return;
		const theme = tried?.appearance === shown ? tried : themeOf(chosen[shown] ?? last[shown]);
		paint(theme, last.tint);
	}, [last, tried, chosen, shown]);
	const worn = last?.skin;
	useLayoutEffect(() => {
		if (worn !== undefined) wear(worn);
	}, [worn]);
	useLayoutEffect(() => {
		if (last === undefined) return;
		keep({
			choice: last,
			tokens: { light: tokensOf(last.light, last.tint), dark: tokensOf(last.dark, last.tint) },
		});
	}, [last]);
	useLayoutEffect(() => {
		if (chosen.light !== undefined && chosen.light === light) choosing("light", undefined);
		if (chosen.dark !== undefined && chosen.dark === dark) choosing("dark", undefined);
	}, [chosen, light, dark]);
	return worn === "yohaku" ? <Yohaku /> : null;
}

/** The person's choice, what shows, and how to change it. Each change rejects where it could not be saved. */
export type Look = Choice & {
	/** The appearance the page shows now. */
	readonly shown: Appearance;
	readonly setMode: (mode: Choice["mode"], ctx: Context) => Promise<void>;
	readonly setTint: (tint: boolean, ctx: Context) => Promise<void>;
	readonly setSkin: (skin: Skin, ctx: Context) => Promise<void>;
	/** Makes a theme the one of its appearance, or a pair's two sides those of both. */
	readonly choose: (one: Wearable, ctx: Context) => Promise<void>;
};

/** Whether `one` is what the person has on: a pair, when both its sides are. */
export const wears = (look: Choice, one: Wearable): boolean =>
	isPair(one) ? look.light === one.light.id && look.dark === one.dark.id : look[one.appearance] === one.id;

export function useLook(): Look {
	const [mode, setMode] = usePreference(Theme);
	const [light, setLight] = usePreference(LightTheme);
	const [dark, setDark] = usePreference(DarkTheme);
	const [tint, setTint] = usePreference(TintInterface);
	const [skin, setSkin] = usePreference(LookPreference);
	const { chosen } = useAhead();
	const choose = useCallback(
		async (one: Wearable, ctx: Context) => {
			const themes = isPair(one) ? [one.light, one.dark] : [one];
			await Promise.all(
				themes.map(async ({ appearance, id }) => {
					choosing(appearance, id);
					try {
						await (appearance === "light" ? setLight : setDark)(id, ctx);
					} catch (error) {
						choosing(appearance, undefined);
						throw error;
					}
				}),
			);
		},
		[setLight, setDark],
	);
	return {
		mode,
		light: chosen.light ?? light,
		dark: chosen.dark ?? dark,
		tint,
		skin,
		shown: useShown(mode),
		setMode,
		setTint,
		setSkin,
		choose,
	};
}
