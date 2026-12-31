// What a person chooses: a theme for each appearance, a paper for each light one, whether the interface takes its colours, and a look. Kept per person by the
// preferences plugin, so it follows them to every browser. Which appearance shows is Pi's own Theme preference
// (`pi.chrome.theme`: System, Light or Dark), never a second mode here.

import { bool, map, oneOf, str } from "@earendil-works/pi-roam/v1";
import { themesPlugin } from "./plugin.ts";
import { DEFAULT_SKIN, SKINS, type Skin } from "./skins.ts";
import { DEFAULT_PAIR, themesOf } from "./themes/catalogue.ts";
import type { Papers as PapersByTheme } from "./themes/papers.ts";
import { DEFAULT_WIDTH, WIDTHS, type Width } from "./widths.ts";

/** The theme of the light appearance, by id. */
export const LightTheme = themesPlugin.preference<string>("light", {
	version: 1,
	schema: oneOf(...themesOf.light.map(({ id }) => id)),
	default: DEFAULT_PAIR.light.id,
});

/** The theme of the dark appearance, by id. */
export const DarkTheme = themesPlugin.preference<string>("dark", {
	version: 1,
	schema: oneOf(...themesOf.dark.map(({ id }) => id)),
	default: DEFAULT_PAIR.dark.id,
});

/** The paper each light theme stands on: every theme remembers its own. */
export const Papers = themesPlugin.preference<PapersByTheme>("papers", {
	version: 1,
	schema: map(str()),
	default: {},
});

/** Whether the theme colours the interface too, or only its links, buttons, status and code. */
export const TintInterface = themesPlugin.preference<boolean>("tint", {
	version: 1,
	schema: bool(),
	default: true,
});

/** The look: how Pi's parts are shaped, whatever the theme (`skins.ts`). */
export const Look = themesPlugin.preference<Skin>("skin", {
	version: 1,
	schema: oneOf(...SKINS),
	default: DEFAULT_SKIN,
});

/** How wide a conversation's column runs on desktop (`widths.ts`). */
export const TextWidth = themesPlugin.preference<Width>("width", {
	version: 1,
	schema: oneOf(...WIDTHS),
	default: DEFAULT_WIDTH,
});
