// A person's preferences in a component test's page (`componentPage`), set as from another of their browsers.
import { BACKGROUND_CONTEXT, type JsonValue, type Preference } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";

/** Sets `preference` of the page's person on the server: before `render` for what the page starts with, or live. */
export async function setPreference<T extends JsonValue>(
	{ host }: Pick<ComponentPage, "host">,
	preference: Preference<T>,
	value: T,
): Promise<void> {
	const mine = await host.get(MyPreferences, { key: preference.name }, BACKGROUND_CONTEXT);
	try {
		await mine.set({ version: preference.version, value }, BACKGROUND_CONTEXT);
	} finally {
		mine.release();
	}
}
