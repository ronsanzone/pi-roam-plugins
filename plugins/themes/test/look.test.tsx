// The themes in a page of a real browser on a real server: what draws the page follows the preferences, a theme tried on
// leaves nothing behind, and the plugin's end gives Pi's own look back. The colours read are those set on `<html>`. What
// follows the device's appearance live is `device.test.ts`'s.
import assert from "node:assert/strict";
import { it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	type ComponentPage,
	type ComponentPageOptions,
	closePage,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";
import { setPreference } from "../../../shared/page-tests/preferences.ts";
import { HEAD_SCRIPT, TINTED } from "../first-paint.ts";
import { DarkTheme, LightTheme, Look, TintInterface } from "../preferences.ts";
import { SKIN } from "../skins.ts";
import { matching } from "../theme-switcher.tsx";
import { themeOf, themesOf } from "../themes/catalogue.ts";
import { ThemesSection } from "../themes-section.tsx";

let page: ComponentPage;

async function opened(options: ComponentPageOptions = {}): Promise<void> {
	page = await componentPage({
		builtIns: ["things", "transcript", "mentions", "preferences", "commands"],
		colorScheme: "dark",
		...options,
	});
}

const root = () => document.documentElement;
const canvas = () => root().style.getPropertyValue("--semantic-color-background-canvas");
const shows = (id: string) => waitFor(() => assert.equal(canvas(), themeOf(id).background));
const calls = () => page.calls.log.filter(({ method }) => method === "set");
const sets = () => calls().map(({ args }) => args[0]);
const option = (id: string) => document.querySelector<HTMLElement>(`[role="option"][data-theme="${id}"]`)!;

/** The command menu's keys, as the machine the browser runs on has them. */
const COMMAND_MENU = /^Mac/.test(navigator.platform) ? "{Meta>}k{/Meta}" : "{Control>}k{/Control}";

/** Opens the switcher as a person does: the command menu, the command's name, Enter. */
async function openSwitcher(phone = false): Promise<void> {
	await page.user.keyboard(COMMAND_MENU);
	await waitFor(() => assert.ok(document.querySelector("[data-command-menu] input") !== null));
	await page.user.type(document.querySelector("[data-command-menu] input")!, "change th");
	await page.user.click(await page.screen.findByRole("option", { name: "Change Theme…" }));
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") !== null));
	// A desktop's switcher takes the keyboard; a phone's leaves its keyboard down.
	if (!phone)
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("role"), "combobox", "the field focused"));
}

it("follows Pi's own Theme preference and each appearance's theme, live", async () => {
	await opened();
	await setPreference(page, Theme, "light");
	page.render(<p />);
	await shows("glacier-mint");
	await setPreference(page, DarkTheme, "waffle-cat");
	await setPreference(page, LightTheme, "orchard-breeze");
	await shows("orchard-breeze");
	await setPreference(page, Theme, "dark");
	await shows("waffle-cat");
});

it("leaves Pi's own surfaces without the tint, and still colours links and code", async () => {
	await opened();
	await setPreference(page, TintInterface, false);
	page.render(<p />);
	await waitFor(() => assert.notEqual(root().style.getPropertyValue("--semantic-color-text-code-keyword"), ""));
	assert.equal(canvas(), "");
	assert.ok(!root().hasAttribute(TINTED));
	await setPreference(page, TintInterface, true);
	await shows("merino-dark");
});

it("gives Pi's own look back when the plugin goes", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	await closePage();
	assert.equal(root().getAttribute("style") ?? "", "");
	assert.ok(!root().hasAttribute(TINTED));
	assert.ok(document.querySelector('meta[name="theme-color"]') === null);
});

it("wears the look a person chose, live, kept for the next page, and takes it off when the plugin goes", async () => {
	await opened();
	await setPreference(page, Look, "ledger");
	page.render(<p />);
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "ledger"));
	await setPreference(page, Look, "threads");
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "threads"));
	await setPreference(page, Look, "original");
	await waitFor(() => assert.ok(!root().hasAttribute(SKIN), "Pi's own look is no attribute"));
	await setPreference(page, Look, "threads");
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "threads"));
	await closePage();
	assert.ok(!root().hasAttribute(SKIN));
	// The next page's head, over what this browser kept.
	new Function(HEAD_SCRIPT)();
	assert.equal(root().getAttribute(SKIN), "threads");
});

/** A conversation's rows as Pi draws them, as far as the look Yohaku reads them. */
function Chat({ said }: { readonly said: readonly (readonly [key: string, at: string, own: boolean])[] }) {
	return (
		<div data-transcript-scroller="">
			<div data-selectable="">
				<div data-row-key="edge">
					<p data-transcript-edge="start">Start of conversation</p>
				</div>
				{said.map(([key, at, own]) => (
					<div data-row-key={key} key={key}>
						<article data-transcript-user={own ? "own" : "agent"}>
							<time dateTime={at}>{at}</time>
						</article>
					</div>
				))}
			</div>
		</div>
	);
}

it("marks a pause in the look Yohaku, also as messages come, and takes every mark back with the look", async () => {
	await opened();
	const early = [
		["a", "2026-10-11T09:00:00Z", true],
		["b", "2026-10-11T11:00:00Z", false],
	] as const;
	page.render(<Chat said={early} />);
	await setPreference(page, Look, "yohaku");
	const marked = () =>
		[...document.querySelectorAll("[data-themes-pause]")].map((row) => row.getAttribute("data-row-key"));
	await waitFor(() => assert.ok(document.querySelector("[data-themes-began]") !== null, "the start says since when"));
	assert.deepEqual(marked(), [], "an agent's report is no pause");
	page.render(<Chat said={[...early, ["c", "2026-10-11T11:01:00Z", true]]} />);
	await waitFor(() =>
		assert.deepEqual(marked(), ["b"], "the person came back: it hangs on the row above their words"),
	);
	const left = () =>
		[...document.querySelectorAll("*")].filter((e) =>
			[...e.attributes].some(({ name }) => /^data-themes-(pause|began|tapped|waits)/.test(name)),
		).length;
	await setPreference(page, Look, "original");
	await waitFor(() => assert.equal(left(), 0));
	await setPreference(page, Look, "yohaku");
	await waitFor(() => assert.deepEqual(marked(), ["b"]));
});

it("offers the looks in the settings, and goes through them with Switch Look", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("merino-dark");
	const radio = (skin: string) => document.querySelector<HTMLInputElement>(`[data-themes-skin="${skin}"]`)!;
	assert.ok(radio("original").checked);
	await page.user.click(radio("ledger").closest("label")!);
	await waitFor(() => assert.deepEqual(sets(), [{ version: 1, value: "ledger" }]));
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "ledger"));
	await page.user.keyboard(COMMAND_MENU);
	await waitFor(() => assert.ok(document.querySelector("[data-command-menu] input") !== null));
	await page.user.type(document.querySelector("[data-command-menu] input")!, "switch look");
	await page.user.click(await page.screen.findByRole("option", { name: "Switch Look" }));
	await waitFor(() => assert.deepEqual(sets().at(-1), { version: 1, value: "threads" }));
	await waitFor(() => assert.equal(root().getAttribute(SKIN), "threads"));
	await page.loaded();
});

it("tells terminals of a new theme by the attribute they watch, leaving it as it was", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	let told = 0;
	const observer = new MutationObserver(() => told++);
	observer.observe(root(), { attributeFilter: ["data-color-scheme"] });
	await setPreference(page, DarkTheme, "waffle-cat");
	await shows("waffle-cat");
	await waitFor(() => assert.ok(told > 0));
	observer.disconnect();
	assert.equal(root().dataset.colorScheme, undefined);
});

it("draws the kept look before anything loads, in the appearance of the moment", async (t) => {
	await opened();
	await setPreference(page, DarkTheme, "waffle-cat");
	page.render(<p />);
	await shows("waffle-cat");
	await closePage();
	assert.equal(canvas(), "", "nothing of the plugin is left on the page");
	const device = t.mock.method(window, "matchMedia", () => ({ matches: false }));
	new Function(HEAD_SCRIPT)();
	assert.equal(canvas(), themeOf("glacier-mint").background);
	assert.equal(document.querySelector('meta[name="theme-color"]')?.getAttribute("content"), canvas());
	device.mock.restore();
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
	await page.user.click(page.screen.getByRole("radio", { name: "Light" }).closest("label")!);
	await shows("glacier-mint");
	assert.deepEqual(
		calls().map(({ params }) => params),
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
	await page.user.keyboard("waffle cat");
	await shows("waffle-cat");
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	assert.deepEqual(sets(), [{ version: 1, value: "waffle-cat" }]);
	await shows("waffle-cat");
});

it("gives the page back when the switcher is left with the browser's Back", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	await openSwitcher();
	await page.user.keyboard("{ArrowDown}");
	await shows("waffle-cat");
	history.back();
	await shows("merino-dark");
});

it("tries on by a tap on a phone, and keeps by its button", async () => {
	await opened({ viewport: PHONE });
	page.render(<p />);
	await shows("merino-dark");
	await openSwitcher(true);
	await page.user.click(option("waffle-cat"));
	await shows("waffle-cat");
	assert.deepEqual(sets(), []);
	await page.user.click(page.screen.getByRole("button", { name: "Use Waffle Cat" }));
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
	assert.equal(matching(themesOf.dark, " ").length, 31);
});

it("puts both sides of a pair on in one press, and still takes one side alone", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("merino-dark");
	const pair = document.querySelector<HTMLElement>('[data-themes-pair="yuki-akari"]')!;
	const pressed = () => pair.getAttribute("aria-pressed");
	const values = () => sets().map((set) => (set as { value: string }).value);
	assert.equal(pressed(), "false");
	await page.user.click(pair);
	await waitFor(() => assert.deepEqual(values().sort(), ["yuki-akari-dark", "yuki-akari-light"]));
	await waitFor(() => assert.equal(pressed(), "true"));
	pair.blur();
	await page.user.hover(document.querySelector("[data-themes-tint]")!);
	await shows("yuki-akari-dark");
	await setPreference(page, Theme, "light");
	await shows("yuki-akari-light");
	await page.user.click(option("glacier-mint"));
	await shows("glacier-mint");
	await waitFor(() => assert.equal(pressed(), "false", "one side alone is not the pair"));
	assert.equal(option("yuki-akari-dark").getAttribute("aria-selected"), "true");
});

it("puts a pair on from the command menu, and gives the page back on Escape", async () => {
	await opened();
	page.render(<p />);
	await shows("merino-dark");
	await openSwitcher();
	await page.user.keyboard("yuki");
	await shows("yuki-akari-dark");
	await page.user.keyboard("{Escape}");
	await shows("merino-dark");
	assert.deepEqual(sets(), []);
	await openSwitcher();
	await page.user.keyboard("yuki{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	assert.equal(sets().length, 2);
	await shows("yuki-akari-dark");
	await setPreference(page, Theme, "light");
	await shows("yuki-akari-light");
});
