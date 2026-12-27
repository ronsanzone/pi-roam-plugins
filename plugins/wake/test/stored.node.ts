// What the page's tests do on the case's server, in the test's process.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { Routine, RoutineId } from "../contract.ts";
import { Routines } from "../store.ts";

/** Stores `routine` in `thing`, as time passing would have left it. */
export async function storeRoutine(thing: RoutineId, routine: Routine): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(Routines, {});
		const row = (await store.all({}, ctx)).find((each) => each.thing === thing)!;
		await store.clear({ thing }, ctx);
		await store.put({ ...row, routine }, ctx);
	}, context);
}
