// An agent's one way to the owner's phone.
import { defineFacet, idOf, invalid, obj, oneOf, opt, str, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { NoticesKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, NoticesKind, {
		description:
			"Notifications to the owner's phone, for when they asked to be told, or something can't wait until they look here.",
		tools: ({ here }) => [
			defineTool({
				name: "say",
				description:
					"Sends a notification to the owner's phone; a tap opens this session. Only when they asked for one, or need " +
					"to act and may not be here: what you write in your answer is seen when they next look. One for a piece of " +
					"work, never its progress. `title`: a few words; `text`: what happened and what is needed, whole in a " +
					"sentence or two, as it shows on a locked screen: no secrets. `urgency`: `normal` (left out) waits out their " +
					"quiet hours, `now` wakes them. Answers `state`: `sent`, `waiting` (with `until`), `nowhere` (they have no " +
					"device on: Notifications in their settings) or `failed`.",
				parameters: obj({
					title: str({ min: 1, max: 80 }),
					text: str({ min: 1, max: 500 }),
					urgency: opt(oneOf("normal", "now")),
				}),
				structuredOutputSchema: obj({ state: oneOf("waiting", "sent", "failed", "nowhere"), until: opt(str()) }),
				execute: async ({ title, text, urgency }, api, context) => {
					const call = `${String(api.taskId)}:${JSON.stringify([title, text])}`;
					const { state, due } = await chord(async (ctx) => {
						const { workspace } = await until(here.info, () => true, ctx);
						const things = await ctx.get(ThingsList, { workspace, kind: NoticesKind.name, from: "" });
						const { rows } = await until(things.list, () => true, ctx);
						const row = rows.findLast((each) => !each.hidden);
						const id = row && idOf(NoticesKind, row);
						if (id === undefined) throw invalid("args", "notifications are switched off here");
						const notices = await getThingWith(NoticesKind, id, "notify", ctx);
						return notices.say({ title, text, urgency: urgency ?? "normal", call }, ctx);
					}, context);
					return answered({ state, ...(state === "waiting" ? { until: new Date(due).toString() } : {}) });
				},
			}),
		],
	});
});
