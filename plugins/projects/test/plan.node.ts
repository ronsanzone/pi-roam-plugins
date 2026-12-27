// What the page's tests do on the case's server, in the test's process.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { CoordinatorId, Plan } from "../contract.ts";
import { Coordinators } from "../store.ts";

/** The plan of `thing`, as the server has it. */
export async function planOf(thing: CoordinatorId): Promise<Plan | undefined> {
	return caseServer().host.root(
		async (ctx) => (await (await ctx.get(Coordinators, {})).read({ thing }, ctx))?.board,
		context,
	);
}

/** Stores `plan` in `thing`, as its coordinator and the time since would have left it. */
export async function storePlan(thing: CoordinatorId, plan: Plan): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(Coordinators, {});
		const row = (await store.read({ thing }, ctx))!;
		await store.clear({ thing }, ctx);
		await store.put({ ...row, board: plan }, ctx);
	}, context);
}

/** A folder of the case's own server, for its project's sessions. */
export async function projectFolder(): Promise<string> {
	return caseServer().dataDir;
}
