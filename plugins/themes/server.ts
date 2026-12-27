// The themes on the server: the person's preferences, the head script that draws their theme from the first frame, and
// the theme drafts the studio shows.

import { defineFacet, type FacetHost, invalid, type PiRoamPrincipal, uuidv7 } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { withColor } from "./colors.ts";
import { COMMENTS_MAX, Draft, DraftKind, type Side } from "./contract.ts";
import { HEAD_SCRIPT } from "./first-paint.ts";
import { messages } from "./messages.ts";
import { themesPlugin } from "./plugin.ts";
import { DarkTheme, LightTheme, Look, TintInterface } from "./preferences.ts";
import { themeOf } from "./themes/catalogue.ts";
import type { ThemeData } from "./themes/theme.ts";

const EMPTY: Draft = { light: null, dark: null, from: null, comments: [] };
const DraftValue = themesPlugin.thingValue(DraftKind, "family", { version: 1, schema: Draft, empty: EMPTY });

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
	self.contribute(Preferences, [LightTheme, DarkTheme, TintInterface, Look]);
	self.contribute(PageHeadScripts, { source: HEAD_SCRIPT, when: "always" });
	thingServer(host, DraftKind, {
		values: [DraftValue],
		implement: ({ thing, self }) => {
			const draft = DraftValue.at(self, thing);
			const inComment =
				(id: string, change: (comment: Draft["comments"][number]) => Draft["comments"][number]) =>
				(now: Draft): Draft => {
					if (!now.comments.some((comment) => comment.id === id))
						throw invalid("args", "ronsanzone.themes: the draft has no such comment", {
							message: messages.message("noComment"),
						});
					return { ...now, comments: now.comments.map((each) => (each.id === id ? change(each) : each)) };
				};
			const full = () =>
				invalid("args", `ronsanzone.themes: ${COMMENTS_MAX} is the limit`, {
					message: messages.message("tooManyComments"),
				});
			return {
				draft: () => draft.value,
				setColor: ({ side, color, value }, ctx) =>
					draft.update((now) => {
						const theme = now[side];
						if (theme === null)
							throw invalid("args", `ronsanzone.themes: the ${side} side is empty`, {
								message: messages.message("emptySide"),
							});
						return { ...now, [side]: withColor(theme, color, value) };
					}, ctx),
				setSide: ({ side, theme }, ctx) => draft.update((now) => ({ ...now, [side]: fitting(side, theme) }), ctx),
				comment: ({ about, text }, ctx) => {
					const comment = { id: uuidv7(), about, text, by: byOf(ctx.principal), at: Date.now() };
					return draft.update((now) => {
						if (now.comments.length >= COMMENTS_MAX) throw full();
						return { ...now, comments: [...now.comments, { ...comment, answers: [], resolved: false }] };
					}, ctx);
				},
				answer: ({ comment, text }, ctx) => {
					const answer = { text, by: byOf(ctx.principal), at: Date.now() };
					return draft.update(
						inComment(comment, (each) => {
							if (each.answers.length >= COMMENTS_MAX) throw full();
							return { ...each, answers: [...each.answers, answer] };
						}),
						ctx,
					);
				},
				resolve: ({ comment, resolved }, ctx) =>
					draft.update(
						inComment(comment, (each) => ({ ...each, resolved })),
						ctx,
					),
			};
		},
		making: async ({ thing, input: { from, light, dark } }, ctx) => {
			const start = from === undefined ? undefined : themeOf(from);
			await DraftValue.start(
				thing,
				{
					...EMPTY,
					...(start === undefined ? {} : { from: start.id, [start.appearance]: start }),
					...(light === undefined ? {} : { light: fitting("light", light) }),
					...(dark === undefined ? {} : { dark: fitting("dark", dark) }),
				},
				ctx,
			);
		},
	});
});
