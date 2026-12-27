// What the page's tests do on the case's server, in the test's process.
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { caseServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Exporter, type Shipping } from "../../../shared/page-tests/usage-exporter/contract.ts";
import { UsageAdmin } from "../contract.ts";

/** Sets how the exporter stands, and waits until Usage says so: one new revision of its status. */
export async function ship(shipping: Shipping | null): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const { status } = await ctx.get(UsageAdmin, {});
		const { revision } = status.value;
		await (await ctx.get(Exporter, {})).ship({ shipping }, ctx);
		await until(status, (now) => now.revision > revision, within("Usage's status", ctx));
	}, context);
}
