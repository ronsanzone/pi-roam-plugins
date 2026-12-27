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
import { WEARABLES } from "./themes/catalogue.ts";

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
export const WORDS_MAX = 4_000;
export const Words = str({ min: 1, max: WORDS_MAX });
export const CommentId = str({ min: 1, max: 60 });
export const ChangeId = str({ min: 1, max: 60 });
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
	/** The shipped pair or theme it started from, by id, maybe one no longer here: what it is compared with first. */
	from: nullable(str()),
	/** Oldest first. */
	comments: arr(Comment),
});
export type Draft = Static<typeof Draft>;

/** What a person looks at on a draft (`studio.tsx`): theirs alone, kept by their browser. */
export const View = obj({
	side: nullable(Side),
	/** What the draft is compared with, by the choice's value (`beside.ts`); `null`: what it started from. */
	beside: nullable(str()),
	/** Whether the colours, comments and changes are open. */
	editing: bool(),
	/** While editing: samples of what Pi draws in the frames' place of the page. */
	samples: bool(),
	color: Color,
});

/** The most comments a draft holds, and answers a comment. */
export const COMMENTS_MAX = 200;

const CHANGE = { id: ChangeId, side: Side, color: nullable(Color), by: By, at: int() };
/** A change of the draft's colours, which a person can go back to before. */
export const Change = obj({
	...CHANGE,
	/**
	 * `color`: one colour; `side`: a side written whole; `emptied`; `several`: more than one of these for one request to
	 * an agent (`side`: the last one's); `back`: gone back to before another change.
	 */
	kind: oneOf("color", "side", "emptied", "several", "back"),
});
/** As 0.4.0 had it. */
export const ChangeV1 = obj({ ...CHANGE, kind: oneOf("color", "side", "emptied", "back") });
export type Change = Static<typeof Change>;

/** The most changes a draft remembers. */
export const CHANGES_MAX = 20;

/** A pair or a theme the plugin ships, by its id. */
export const Shipped = oneOf(...WEARABLES.map(({ id }) => id));

export const DraftInput = obj({
	from: opt(Shipped),
	light: opt(Theme),
	dark: opt(Theme),
});

/** The draft kind as 0.4.0 had it. */
export const DraftKindV1 = themesPlugin.thing("draft", {
	version: 1,
	make: { atLeast: editor },
	state: {
		draft: Draft,
		/** Newest first. */
		changes: arr(ChangeV1),
	},
	methods: {
		setColor: method(obj({ side: Side, color: Color, value: Hex })),
		/** Fills a side with a whole theme, or empties it. */
		setSide: method(obj({ side: Side, theme: nullable(Theme) })),
		/** Puts both sides back as they were before a change; that is a change too, so nothing is lost. */
		goBack: method(obj({ change: ChangeId })),
		comment: method(obj({ about: About, text: Words })),
		answer: method(obj({ comment: CommentId, text: Words })),
		resolve: method(obj({ comment: CommentId, resolved: bool() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["draft", "changes"], atLeast: viewer },
		discuss: {
			label: messages.message("tickComment"),
			gives: ["read", "comment", "answer", "resolve"],
			atLeast: participant,
		},
		edit: {
			label: messages.message("tickEdit"),
			gives: ["discuss", "setColor", "setSide", "goBack"],
			atLeast: editor,
		},
	},
	input: DraftInput,
});

/** What an agent's changes share that it makes for one request: they are one to go back to before. */
const Request = opt(str({ min: 1, max: 200 }));

/** Version 2: an agent's changes for one request count as one. */
export const DraftKind = DraftKindV1.evolve((e) =>
	e
		.state("changes", arr(Change))
		.args("setColor", obj({ side: Side, color: Color, value: Hex, request: Request }))
		.args("setSide", obj({ side: Side, theme: nullable(Theme), request: Request })),
);

export type DraftId = IdOf<typeof DraftKind>;
export const DraftId = str<DraftId>();
