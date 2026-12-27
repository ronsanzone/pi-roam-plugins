// The draft kind (`ronsanzone.themes.draft`): a theme being made, as a family of a light and a dark side, and what
// people and agents say about it. Data only.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { COLOR_NAMES } from "./colors.ts";
import { messages } from "./messages.ts";
import { themesPlugin } from "./plugin.ts";
import { THEMES } from "./themes/catalogue.ts";

/** A draft's one view, the studio. */
export const StudioView = themesPlugin.view("studio");

export const Hex = str({ pattern: "^#[0-9a-f]{6}$" });
export const Side = oneOf("light", "dark");
export type Side = Static<typeof Side>;
export const Color = oneOf(...COLOR_NAMES);

/** A theme as `themes/theme.ts` has it, checked. */
export const Theme = obj({
	id: str({ pattern: "^[a-z0-9-]{1,80}$" }),
	name: str({ min: 1, max: 80 }),
	appearance: Side,
	background: Hex,
	foreground: Hex,
	cursor: Hex,
	cursorText: Hex,
	selection: Hex,
	selectionText: Hex,
	ansi: str({ pattern: "^#[0-9a-f]{6}( #[0-9a-f]{6}){15}$" }),
	roles: obj({
		sidebar: Hex,
		raised: Hex,
		strokeSubtle: Hex,
		secondary: Hex,
		tertiary: Hex,
		accent: Hex,
		accentSolid: Hex,
		accentOnSolid: Hex,
		danger: Hex,
		dangerSolid: Hex,
		success: Hex,
		successSolid: Hex,
		warning: Hex,
		warningSolid: Hex,
		info: Hex,
		infoSolid: Hex,
	}),
});

const By = obj({ name: str(), agent: bool() });
/** What a comment is about: one colour of one side, or (`null`) the draft as a whole. */
export const About = nullable(obj({ side: Side, color: Color }));
export type About = Static<typeof About>;
export const Words = str({ min: 1, max: 4_000 });
export const CommentId = str({ min: 1, max: 60 });
export const Comment = obj({
	id: CommentId,
	about: About,
	text: Words,
	by: By,
	at: int(),
	answers: arr(obj({ text: Words, by: By, at: int() })),
	resolved: bool(),
});
export type Comment = Static<typeof Comment>;

export const Draft = obj({
	/** A side is `null` until it is filled. */
	light: nullable(Theme),
	dark: nullable(Theme),
	/** The shipped theme it started from, by id: what its frame is compared with first. */
	from: nullable(str()),
	/** Oldest first. */
	comments: arr(Comment),
});
export type Draft = Static<typeof Draft>;

/** The most comments a draft holds, and answers a comment. */
export const COMMENTS_MAX = 200;

/** A theme the plugin ships, by its id. */
export const Shipped = oneOf(...THEMES.map(({ id }) => id));

export const DraftInput = obj({
	from: opt(Shipped),
	light: opt(Theme),
	dark: opt(Theme),
});

export const DraftKind = themesPlugin.thing("draft", {
	version: 1,
	make: { atLeast: editor },
	state: { draft: Draft },
	methods: {
		setColor: method(obj({ side: Side, color: Color, value: Hex })),
		/** Fills a side with a whole theme, or empties it. */
		setSide: method(obj({ side: Side, theme: nullable(Theme) })),
		comment: method(obj({ about: About, text: Words })),
		answer: method(obj({ comment: CommentId, text: Words })),
		resolve: method(obj({ comment: CommentId, resolved: bool() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["draft"], atLeast: viewer },
		discuss: {
			label: messages.message("tickComment"),
			gives: ["read", "comment", "answer", "resolve"],
			atLeast: participant,
		},
		edit: { label: messages.message("tickEdit"), gives: ["discuss", "setColor", "setSide"], atLeast: editor },
	},
	input: DraftInput,
});

export type DraftId = IdOf<typeof DraftKind>;
export const DraftId = str<DraftId>();
