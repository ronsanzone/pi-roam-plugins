// The themes on page stand-ins: what draws the page follows the preferences, a theme tried on leaves nothing behind, and
// the plugin's end gives Pi's own look back. The colours read are those set on `<html>`; what they look like is a
// browser's to show.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, type PageStandInsOptions, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { fireEvent, waitFor } from "@testing-library/dom";
import { HEAD_SCRIPT, TINTED } from "../first-paint.ts";
import { DarkTheme, LightTheme, Look, TintInterface } from "../preferences.ts";
import { SKIN } from "../skins.ts";
import { matching } from "../theme-switcher.tsx";
import { themeOf, themesOf } from "../themes/catalogue.ts";
import { ThemesSection } from "../themes-section.tsx";
import web from "../web.tsx";

let page: PageStandIns;
afterEach(() => page.close(context));

async function opened(options: Partial<PageStandInsOptions> = {}): Promise<void> {
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things", "transcript", "mentions", "preferences", "commands"],
			facets: [{ name: "ronsanzone.themes", facet: web }],
			colorScheme: "dark",
			...options,
		},
		context,
	);
}

const root = () => document.documentElement;
const canvas = () => root().style.getPropertyValue("--semantic-color-background-canvas");
const shows = (id: string) => waitFor(() => assert.equal(canvas(), themeOf(id).background));
const sets = () => page.log.calls.filter(({ method }) => method === "set").map(({ args }) => args);
const option = (id: string) => document.querySelector<HTMLElement>(`[role="option"][data-theme="${id}"]`)!;

/** Opens the switcher as a person does: the command menu, the command's name, Enter. */
async function openSwitcher(phone = false): Promise<void> {
	await page.user.keyboard("{Control>}k{/Control}");
	await waitFor(() => assert.ok(document.querySelector("[data-command-menu] input") !== null));
	await page.user.type(document.querySelector("[data-command-menu] input")!, "change th");
	await page.user.click(await page.screen.findByRole("option", { name: "Change Theme…" }));
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") !== null));
	// A desktop's switcher takes the keyboard; a phone's leaves its keyboard down.
	if (!phone)
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("role"), "combobox", "the field focused"));
}

it("draws the default pair, the device's appearance deciding, until a person picks", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	page.behavior.setViewport({ width: 1280, height: 900, phone: false }, "light");
	await shows("glacier-mint");
	assert.ok(root().hasAttribute(TINTED));
	assert.deepEqual(page.errors, []);
});

it("follows Pi's own Theme preference and each appearance's theme, live", async () => {
	await opened({ preferences: [[Theme, "light"]] });
	page.render(<p />);
	await shows("glacier-mint");
	page.behavior.setPreference(DarkTheme, "waffle-cat");
	page.behavior.setPreference(LightTheme, "orchard-breeze");
	await shows("orchard-breeze");
	page.behavior.setPreference(Theme, "dark");
	await shows("waffle-cat");
	assert.deepEqual(page.errors, []);
});

it("leaves Pi's own surfaces without the tint, and still colours links and code", async () => {
	await opened({ preferences: [[TintInterface, false]] });
	page.render(<p />);
	await waitFor(() => assert.notEqual(root().style.getPropertyValue("--semantic-color-text-code-keyword"), ""));
	assert.equal(canvas(), "");
	assert.ok(!root().hasAttribute(TINTED));
	page.behavior.setPreference(TintInterface, true);
	await shows("merino-dark");
});

it("gives Pi's own look back when the plugin goes", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	await page.close(context);
	assert.equal(root().getAttribute("style") ?? "", "");
	assert.ok(!root().hasAttribute(TINTED));
	assert.ok(document.querySelector('meta[name="theme-color"]') === null);
	await opened();
});

it("wears the look a person chose, live, kept for the next page, and takes it off when the plugin goes", async () => {
	await opened({ preferences: [[Look, "ledger"]] });
	page.render(<p />);
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "ledger"));
	page.behavior.setPreference(Look, "threads");
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "threads"));
	const kept = { ...localStorage };
	page.behavior.setPreference(Look, "original");
	await waitFor(() => assert.ok(!root().hasAttribute(SKIN), "Pi's own look is no attribute"));
	page.behavior.setPreference(Look, "threads");
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "threads"));
	await page.close(context);
	assert.ok(!root().hasAttribute(SKIN));
	await opened({ storage: kept });
	new Function(HEAD_SCRIPT)();
	assert.equal(root().getAttribute(SKIN), "threads");
	assert.deepEqual(page.errors, []);
});

it("offers the looks in the settings, and goes through them with Switch Look", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("merino-dark");
	const radio = (skin: string) => document.querySelector<HTMLInputElement>(`[data-themes-skin="${skin}"]`)!;
	assert.ok(radio("original").checked);
	await page.user.click(radio("ledger"));
	await waitFor(() => assert.deepEqual(sets(), [{ version: 1, value: "ledger" }]));
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "ledger"));
	await page.user.keyboard("{Control>}k{/Control}");
	await waitFor(() => assert.ok(document.querySelector("[data-command-menu] input") !== null));
	await page.user.type(document.querySelector("[data-command-menu] input")!, "switch look");
	await page.user.click(await page.screen.findByRole("option", { name: "Switch Look" }));
	await waitFor(() => assert.deepEqual(sets().at(-1), { version: 1, value: "threads" }));
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "threads"));
	assert.deepEqual(page.errors, []);
});

it("tells terminals of a new theme by the attribute they watch, leaving it as it was", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	let told = 0;
	const observer = new window.MutationObserver(() => told++);
	observer.observe(root(), { attributeFilter: ["data-color-scheme"] });
	page.behavior.setPreference(DarkTheme, "waffle-cat");
	await shows("waffle-cat");
	await waitFor(() => assert.ok(told > 0));
	observer.disconnect();
	assert.equal(root().dataset.colorScheme, undefined);
});

it("draws the kept look before anything loads, in the appearance of the moment", async () => {
	await opened({ preferences: [[DarkTheme, "waffle-cat"]] });
	page.render(<p />);
	await shows("waffle-cat");
	const kept = { ...localStorage };
	await page.close(context);
	await opened({ storage: kept, colorScheme: "light" });
	new Function(HEAD_SCRIPT)();
	assert.equal(canvas(), themeOf("glacier-mint").background);
	assert.equal(document.querySelector('meta[name="theme-color"]')?.getAttribute("content"), canvas());
	page.behavior.setViewport({ width: 1280, height: 900, phone: false }, "dark");
	new Function(HEAD_SCRIPT)();
	assert.equal(canvas(), themeOf("waffle-cat").background);
	// Whatever else lies in the storage breaks no page.
	for (const junk of ["", "null", "7", "{", '{"choice":{}}']) {
		localStorage.setItem("ronsanzone.themes.first-paint", junk);
		new Function(HEAD_SCRIPT)();
	}
});

it("tries a card on with the arrow keys, keeps it on Enter, and gives the page back otherwise", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("merino-dark");
	const strip = document.querySelector<HTMLElement>('[data-themes-strip="dark"]')!;
	assert.equal(strip.querySelectorAll('[tabindex="0"]').length, 1, "one stop of the Tab key");
	option("merino-dark").focus();
	await page.user.keyboard("{ArrowRight}");
	assert.equal(document.activeElement?.getAttribute("data-theme"), "waffle-cat");
	await shows("waffle-cat");
	assert.deepEqual(sets(), [], "trying on saves nothing");
	option("waffle-cat").blur();
	await shows("merino-dark");
	option("waffle-cat").focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(option("waffle-cat").getAttribute("aria-selected"), "true"));
	assert.deepEqual(sets(), [{ version: 1, value: "waffle-cat" }]);
	option("waffle-cat").blur();
	await shows("waffle-cat");
	assert.deepEqual(page.errors, []);
});

it("keeps the page as it is while the other appearance's theme is picked", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("merino-dark");
	await page.user.click(option("alpine-milk"));
	await waitFor(() => assert.equal(option("alpine-milk").getAttribute("aria-selected"), "true"));
	await shows("merino-dark");
});

it("changes Pi's own Theme preference, never a mode of its own", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("merino-dark");
	await page.user.click(page.screen.getByRole("radio", { name: "Light" }));
	await shows("glacier-mint");
	assert.deepEqual(
		page.log.calls.filter(({ method }) => method === "set").map(({ params }) => params),
		[{ key: "pi.chrome.theme" }],
	);
});

it("switches from the command menu: highlighted is worn, Escape gives it back, Enter keeps it", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	await openSwitcher();
	await page.user.keyboard("{ArrowDown}");
	await shows("waffle-cat");
	await page.user.keyboard("{Escape}");
	await shows("merino-dark");
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	assert.deepEqual(sets(), []);
	await openSwitcher();
	await page.user.keyboard("wfl");
	await shows("waffle-cat");
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	assert.deepEqual(sets(), [{ version: 1, value: "waffle-cat" }]);
	await shows("waffle-cat");
	assert.deepEqual(page.errors, []);
});

it("gives the page back when the switcher is left with the browser's Back", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	await openSwitcher();
	await page.user.keyboard("{ArrowDown}");
	await shows("waffle-cat");
	page.back();
	await shows("merino-dark");
});

it("tries on by a tap on a phone, and keeps by its button", async () => {
	await opened({ viewport: PHONE });
	page.render(<p />);
	await shows("merino-dark");
	await openSwitcher(true);
	fireEvent.click(option("waffle-cat"));
	await shows("waffle-cat");
	assert.deepEqual(sets(), []);
	fireEvent.click(page.screen.getByRole("button", { name: "Use Waffle Cat" }));
	await waitFor(() => assert.deepEqual(sets(), [{ version: 1, value: "waffle-cat" }]));
});

it("finds a theme by its words, their starts or letters in order", () => {
	const first = (query: string) => matching(themesOf.dark, query)[0]?.id;
	assert.equal(first("waffle"), "waffle-cat");
	assert.deepEqual(
		matching(themesOf.dark, "cat")
			.slice(0, 2)
			.map(({ id }) => id),
		["cathode-amber", "waffle-cat"],
	);
	assert.equal(first("hze"), "heliotrope-haze");
	assert.equal(first("zzz"), undefined);
	assert.equal(matching(themesOf.dark, " ").length, 29);
});
