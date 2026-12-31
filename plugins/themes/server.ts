// The themes on the server: the person's preferences, the head script that draws their theme from the first frame, and
// the theme drafts the studio shows.

import { defineFacet, type FacetHost, invalid, type PiRoamPrincipal, uuidv7 } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { colorOf, withColor } from "./colors.ts";
import { CHANGES_MAX, type Change, COMMENTS_MAX, type Comment, type Draft, DraftKind, type Side } from "./contract.ts";
import { Family, type FamilyV1, familyFrom } from "./family.ts";
import { HEAD_SCRIPT } from "./first-paint.ts";
import { messages } from "./messages.ts";
import { themesPlugin } from "./plugin.ts";
import { DarkTheme, LightTheme, Look, Papers, TextWidth, TintInterface } from "./preferences.ts";
import { isPair, wearableOf } from "./themes/catalogue.ts";
import type { ThemeData } from "./themes/theme.ts";

const EMPTY: Draft = { light: null, dark: null, from: null, comments: [] };
const FamilyValue = themesPlugin.thingValue(DraftKind, "family", {
	version: 2,
	schema: Family,
	empty: { draft: EMPTY, past: [] },
	migrate: (old) => familyFrom(old as FamilyV1),
});

/** Within this, one person's changes of one colour are one change: a colour picker gives many on the way to one. */
const ONE_CHANGE_MS = 60_000;

type What = Pick<Change, "kind" | "side" | "color"> & { readonly request?: string | undefined };

/** `family` with `sides` in the place of its own, and what was done and by whom. */
function changed(
	family: Family,
	sides: Partial<Pick<Draft, "light" | "dark">>,
	{ request, ...what }: What,
	principal: PiRoamPrincipal | undefined,
): Family {
	const { draft, past } = family;
	const at = Date.now();
	const by = byOf(principal);
	const asked = principal?.kind === "worker" && request !== undefined ? `${principal.session} ${request}` : null;
	const last = past.at(-1);
	const again =
		what.kind === "color" &&
		last?.change.kind === "color" &&
		last.change.color === what.color &&
		last.change.side === what.side;
	const one = by.agent
		? asked !== null && last?.request === asked
		: again && !last.change.by.agent && last.change.by.name === by.name && at - last.change.at < ONE_CHANGE_MS;
	const several = { ...what, kind: "several", color: null } as const;
	// One with the last keeps the sides as they were before the first of them.
	const entry =
		last !== undefined && one
			? { ...last, change: { ...last.change, ...(again ? {} : several), at } }
			: { change: { ...what, id: uuidv7(), by, at }, request: asked, light: draft.light, dark: draft.dark };
	return {
		draft: { ...draft, ...sides },
		past: [...(one ? past.slice(0, -1) : past), entry].slice(-CHANGES_MAX),
	};
}

function fitting(side: Side, theme: ThemeData | null): ThemeData | null {
	if (theme !== null && theme.appearance !== side)
		throw invalid("args", `ronsanzone.themes: a ${theme.appearance} theme can't be the ${side} side`, {
			message: messages.message("wrongSide"),
		});
	return theme;
}

const byOf = (principal: PiRoamPrincipal | undefined) =>
	principal?.kind === "person" ? { name: principal.name, agent: false } : { name: "", agent: true };

export default defineFacet((host: FacetHost<PiRoamPrincipal>, self) => {
	self.contribute(Preferences, [LightTheme, DarkTheme, Papers, TintInterface, Look, TextWidth]);
	self.contribute(PageHeadScripts, { source: HEAD_SCRIPT, when: "always" });
	thingServer(host, DraftKind, {
		values: [FamilyValue],
		implement: ({ thing, self }) => {
			const family = FamilyValue.at(self, thing);
			/** Changes what the draft says, not its colours. */
			const saying = (change: (now: Draft) => Draft) => (now: Family) => ({ ...now, draft: change(now.draft) });
			const inComment = (id: string, change: (comment: Comment) => Comment) =>
				saying((now) => {
					if (!now.comments.some((comment) => comment.id === id))
						throw invalid("args", "ronsanzone.themes: the draft has no such comment", {
							message: messages.message("noComment"),
						});
					return { ...now, comments: now.comments.map((each) => (each.id === id ? change(each) : each)) };
				});
			const full = () =>
				invalid("args", `ronsanzone.themes: ${COMMENTS_MAX} is the limit`, {
					message: messages.message("tooManyComments"),
				});
			return {
				draft: () => self.derive([family.value], ([{ draft }]) => draft),
				changes: () => self.derive([family.value], ([{ past }]) => past.map(({ change }) => change).reverse()),
				setColor: ({ side, color, value, request }, ctx) =>
					family.update((now) => {
						const theme = now.draft[side];
						if (theme === null)
							throw invalid("args", `ronsanzone.themes: the ${side} side is empty`, {
								message: messages.message("emptySide"),
							});
						if (colorOf(theme, color) === value) return now;
						const sides = { [side]: withColor(theme, color, value) };
						return changed(now, sides, { kind: "color", side, color, request }, ctx.principal);
					}, ctx),
				setSide: ({ side, theme, request }, ctx) =>
					family.update((now) => {
						if (theme === null && now.draft[side] === null) return now;
						const sides = { [side]: fitting(side, theme) };
						const kind = theme === null ? "emptied" : "side";
						return changed(now, sides, { kind, side, color: null, request }, ctx.principal);
					}, ctx),
				goBack: ({ change }, ctx) =>
					family.update((now) => {
						const before = now.past.find((each) => each.change.id === change);
						if (before === undefined)
							throw invalid("args", "ronsanzone.themes: the draft remembers no such change", {
								message: messages.message("noChange"),
							});
						const { light, dark } = before;
						const what = { kind: "back", side: before.change.side, color: null } as const;
						return changed(now, { light, dark }, what, ctx.principal);
					}, ctx),
				comment: ({ about, text }, ctx) => {
					const comment = { id: uuidv7(), about, text, by: byOf(ctx.principal), at: Date.now() };
					return family.update(
						saying((now) => {
							if (now.comments.length >= COMMENTS_MAX) throw full();
							return { ...now, comments: [...now.comments, { ...comment, answers: [], resolved: false }] };
						}),
						ctx,
					);
				},
				answer: ({ comment, text }, ctx) => {
					const answer = { text, by: byOf(ctx.principal), at: Date.now() };
					return family.update(
						inComment(comment, (each) => {
							if (each.answers.length >= COMMENTS_MAX) throw full();
							return { ...each, answers: [...each.answers, answer] };
						}),
						ctx,
					);
				},
				resolve: ({ comment, resolved }, ctx) =>
					family.update(
						inComment(comment, (each) => ({ ...each, resolved })),
						ctx,
					),
			};
		},
		// Pages and workers still on 0.4.0 while an update reaches them.
		accepts: {
			1: {
				state: {
					changes: (now) => now.map((each) => ({ ...each, kind: each.kind === "several" ? "side" : each.kind })),
				},
				methods: { setColor: { args: (asked) => asked }, setSide: { args: (asked) => asked } },
			},
		},
		making: async ({ thing, input: { from, light, dark } }, ctx) => {
			const start = from === undefined ? undefined : wearableOf(from);
			const draft: Draft = {
				...EMPTY,
				...(start === undefined ? {} : { from: start.id }),
				...(start === undefined
					? {}
					: isPair(start)
						? { light: start.light, dark: start.dark }
						: { [start.appearance]: start }),
				...(light === undefined ? {} : { light: fitting("light", light) }),
				...(dark === undefined ? {} : { dark: fitting("dark", dark) }),
			};
			await FamilyValue.start(thing, { draft, past: [] }, ctx);
		},
	});
});
