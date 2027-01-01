// A model by the name an agent or a script knows it by. On a session's worker.
import { type Ctx, invalid, type PiRoamPrincipal, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import type { SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";

type Scope = Ctx<PiRoamPrincipal>;

/** `model` as the session offers it; at the level given, else medium. */
export async function modelOf(model: unknown, here: SessionObjects["here"], ctx: Scope): Promise<ModelChoice> {
	const asked = (typeof model === "string" ? { model } : (model ?? {})) as Partial<ModelChoice>;
	const { workspace } = await until(here.info, () => true, ctx);
	const models = await ctx.get(SessionModels, { workspace, agents: "own" });
	const offered = (await withTicks(models, "worker")!.list({}, ctx)).flatMap(({ provider, models }) =>
		models.map((each) => ({ provider, ...each })),
	);
	const id = (text: string) => text.toLowerCase().replace(/^.*\//, "");
	const found = offered.find(
		(each) =>
			(asked.provider === undefined || each.provider === asked.provider) &&
			asked.model !== undefined &&
			(id(each.model) === id(asked.model) || each.name.toLowerCase() === asked.model.toLowerCase()),
	);
	if (found === undefined) {
		const near = offered.filter(({ model }) => id(model).includes(id(String(asked.model ?? "")).split("-")[0]!));
		const names = (near.length > 0 ? near : offered).slice(0, 12).map(({ model }) => model);
		throw invalid("args", `there is no model ${asked.model}: these are offered: ${names.join(", ")}`);
	}
	const { thinking = "medium" } = asked;
	if (!THINKING_LEVELS.includes(thinking))
		throw invalid("args", `there is no thinking level ${thinking}: give one of ${THINKING_LEVELS.join(", ")}`);
	return { provider: found.provider, model: found.model, thinking } as ModelChoice;
}
