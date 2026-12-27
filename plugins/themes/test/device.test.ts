// The whole page, as a person opens it: the default pair, the device's appearance deciding which of the two shows. A
// full page, because the device changes its appearance while the page is open, which a component's page can't be told.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { TINTED } from "../first-paint.ts";
import { themeOf } from "../themes/catalogue.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("draws the default pair, the device's appearance deciding, until a person picks", async () => {
	const page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP, colorScheme: "dark" }, context);
	try {
		const { browser } = page;
		const shows = (id: string) =>
			browser.wait(
				`document.documentElement.style.getPropertyValue("--semantic-color-background-canvas") === ${JSON.stringify(themeOf(id).background)}`,
			);
		await page.open("/");
		await shows("yuki-akari-dark");
		await browser.colorScheme("light");
		await shows("yuki-akari-light");
		assert.ok(await browser.evaluate(`document.documentElement.hasAttribute(${JSON.stringify(TINTED)})`));
		assert.deepEqual([browser.errors, page.server.errors], [[], []]);
	} finally {
		await page.close(context);
	}
});
