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
import { DarkTheme, LightTheme, Look, Papers, TextWidth, TintInterface } from "../preferences.ts";
import { SKIN } from "../skins.ts";
import { themeOf } from "../themes/catalogue.ts";
import { ThemesSection } from "../themes-section.tsx";
import { WIDTH } from "../widths.ts";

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
const option = (id: string) => document.querySelector<HTMLElement>(`[data-theme="${id}"]`)!;

/** The command menu's keys, as the machine the browser runs on has them. */
const COMMAND_MENU = /^Mac/.test(navigator.platform) ? "{Meta>}k{/Meta}" : "{Control>}k{/Control}";

/** Opens the switcher as a person does: the command menu, the command's name, Enter. */
async function openSwitcher(typed = "change th", name = "Change Theme…"): Promise<void> {
	await page.user.keyboard(COMMAND_MENU);
	await waitFor(() => assert.ok(document.querySelector("[data-command-menu] input") !== null));
	await page.user.type(document.querySelector("[data-command-menu] input")!, typed);
	await page.user.click(await page.screen.findByRole("option", { name }));
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") !== null));
	await waitFor(() => assert.equal(document.activeElement?.getAttribute("role"), "listbox", "the list focused"));
}

it("follows Pi's own Theme preference and each appearance's theme, live", async () => {
	await opened();
	await setPreference(page, Theme, "light");
	page.render(<p />);
	await shows("yuki-akari-light");
	await setPreference(page, DarkTheme, "waffle-cat");
	await setPreference(page, LightTheme, "yama-budo-light");
	await shows("yama-budo-light");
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
	await shows("yuki-akari-dark");
});

it("gives Pi's own look back when the plugin goes", async () => {
	await opened();
	page.render(<p />);
	await shows("yuki-akari-dark");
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

it("sets the text width a person chose, live, kept for the next page, and clears it when the plugin goes", async () => {
	await opened();
	await setPreference(page, TextWidth, "wide");
	page.render(<p />);
	await waitFor(() => assert.equal(root().getAttribute(WIDTH), "wide"));
	await setPreference(page, TextWidth, "default");
	await waitFor(() => assert.ok(!root().hasAttribute(WIDTH), "the default width sets no attribute"));
	await setPreference(page, TextWidth, "full");
	await waitFor(() => assert.equal(root().getAttribute(WIDTH), "full"));
	await closePage();
	assert.ok(!root().hasAttribute(WIDTH));
	new Function(HEAD_SCRIPT)();
	assert.equal(root().getAttribute(WIDTH), "full");
});

it("offers text widths in the settings, and cycles them with Switch Text Width", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("yuki-akari-dark");
	const radio = (width: string) => document.querySelector<HTMLInputElement>(`[data-themes-width="${width}"]`)!;
	assert.ok(radio("default").checked);
	await page.user.click(radio("wide").closest("label")!);
	await waitFor(() => assert.deepEqual(sets(), [{ version: 1, value: "wide" }]));
	await waitFor(() => assert.equal(root().getAttribute(WIDTH), "wide"));
	await page.user.keyboard(COMMAND_MENU);
	await waitFor(() => assert.ok(document.querySelector("[data-command-menu] input") !== null));
	await page.user.type(document.querySelector("[data-command-menu] input")!, "switch text width");
	await page.user.click(await page.screen.findByRole("option", { name: "Switch Text Width" }));
	await waitFor(() => assert.deepEqual(sets().at(-1), { version: 1, value: "full" }));
	await waitFor(() => assert.equal(root().getAttribute(WIDTH), "full"));
	await page.loaded();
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

it("quiets sidebar session timestamps at rest in Yohaku while keeping active, waiting, focused, hovered and status marks visible", async () => {
	await opened();
	page.render(
		<nav data-coding-rail="root">
			<ul>
				<li data-coding-item="idle">
					<div>
						<a data-coding-row="idle" href="#idle">
							<span data-coding-row-name="">Idle chat</span>
						</a>
						<span data-coding-status="" />
						<time data-coding-session-time="">8d</time>
					</div>
				</li>
				<li data-coding-item="active">
					<div>
						<a data-active="" data-coding-row="active" href="#active">
							<span data-coding-row-name="">Active chat</span>
						</a>
						<span data-coding-status="" />
						<time data-coding-session-time="">1m</time>
					</div>
				</li>
				<li data-coding-item="waits" data-themes-waits="">
					<div>
						<a data-coding-row="waits" href="#waits">
							<span data-coding-row-name="">Waiting chat</span>
						</a>
						<span data-coding-status="" />
						<time data-coding-session-time="">3m</time>
					</div>
				</li>
				<li data-coding-item="unread">
					<div>
						<a data-coding-row="unread" href="#unread">
							<span data-coding-row-name="">Unread chat</span>
						</a>
						<span data-coding-status="">●</span>
						<time data-coding-session-time="">11h</time>
					</div>
				</li>
			</ul>
		</nav>,
	);
	const opacity = (selector: string) => getComputedStyle(document.querySelector(selector)!).opacity;

	// Original look leaves sidebar times visible.
	await waitFor(() =>
		assert.ok(document.querySelector('[data-coding-item="idle"] [data-coding-session-time]') !== null),
	);
	assert.equal(opacity('[data-coding-item="idle"] [data-coding-session-time]'), "1");

	await setPreference(page, Look, "yohaku");
	await waitFor(() => assert.equal(opacity('[data-coding-item="idle"] [data-coding-session-time]'), "0"));
	assert.equal(opacity('[data-coding-item="active"] [data-coding-session-time]'), "1");
	// Mark waiting after Yohaku's inbox observer settles (no live inbox request in this fixture).
	document.querySelector('[data-coding-item="waits"]')!.setAttribute("data-themes-waits", "");
	await waitFor(() => assert.equal(opacity('[data-coding-item="waits"] [data-coding-session-time]'), "1"));
	assert.equal(opacity('[data-coding-item="unread"] [data-coding-status]'), "1");

	// Focus reveals the idle row's timestamp.
	document.querySelector<HTMLElement>('[data-coding-row="idle"]')!.focus();
	await waitFor(() => assert.equal(opacity('[data-coding-item="idle"] [data-coding-session-time]'), "1"));
	document.querySelector<HTMLElement>('[data-coding-row="idle"]')!.blur();
	await waitFor(() => assert.equal(opacity('[data-coding-item="idle"] [data-coding-session-time]'), "0"));

	// Hover reveals the idle row's timestamp.
	await page.user.hover(document.querySelector('[data-coding-row="idle"]')!);
	await waitFor(() => assert.equal(opacity('[data-coding-item="idle"] [data-coding-session-time]'), "1"));
});

it("offers the looks in the settings, and goes through them with Switch Look", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("yuki-akari-dark");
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
	await shows("yuki-akari-dark");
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
	assert.equal(canvas(), themeOf("yuki-akari-light").background);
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

it("tries a card on from the keyboard, keeps it on Enter, and gives the page back otherwise", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("yuki-akari-dark");
	option("yama-budo-dark").focus();
	await page.user.tab();
	assert.equal(document.activeElement?.getAttribute("data-theme"), "waffle-cat");
	await shows("waffle-cat");
	assert.deepEqual(sets(), [], "trying on saves nothing");
	option("waffle-cat").blur();
	await shows("yuki-akari-dark");
	option("yama-budo-dark").focus();
	await page.user.tab();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(option("waffle-cat").getAttribute("aria-pressed"), "true"));
	assert.deepEqual(sets(), [{ version: 1, value: "waffle-cat" }]);
	option("waffle-cat").blur();
	await shows("waffle-cat");
});

it("keeps the page as it is while the other appearance's theme is picked", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("yuki-akari-dark");
	await page.user.click(option("yama-budo-light"));
	await waitFor(() => assert.equal(option("yama-budo-light").getAttribute("aria-pressed"), "true"));
	await shows("yuki-akari-dark");
});

it("changes Pi's own Theme preference, never a mode of its own", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("yuki-akari-dark");
	await page.user.click(page.screen.getByRole("radio", { name: "Light" }).closest("label")!);
	await shows("yuki-akari-light");
	assert.deepEqual(
		calls().map(({ params }) => params),
		[{ key: "pi.chrome.theme" }],
	);
});

it("switches from the command menu: highlighted is worn, Escape and Back give it back, Enter keeps it", async () => {
	await opened();
	page.render(<p />);
	await shows("yuki-akari-dark");
	for (const leave of [() => page.user.keyboard("{Escape}"), async () => history.back()]) {
		await openSwitcher();
		await page.user.keyboard("{ArrowUp}");
		await shows("waffle-cat");
		await leave();
		await shows("yuki-akari-dark");
		await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	}
	assert.deepEqual(sets(), []);
	await openSwitcher();
	await page.user.keyboard("{ArrowUp}{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	assert.deepEqual(sets(), [{ version: 1, value: "waffle-cat" }]);
	await shows("waffle-cat");
});

it("tries on by a tap on a phone, and keeps by its button", async () => {
	await opened({ viewport: PHONE });
	page.render(<p />);
	await shows("yuki-akari-dark");
	await openSwitcher();
	await page.user.click(option("waffle-cat"));
	await shows("waffle-cat");
	assert.deepEqual(sets(), []);
	await page.user.click(page.screen.getByRole("button", { name: "Use Waffle Cat" }));
	await waitFor(() => assert.deepEqual(sets(), [{ version: 1, value: "waffle-cat" }]));
});

it("puts both sides of a pair on in one press, and still takes one side alone", async () => {
	await opened();
	page.render(<ThemesSection />);
	await shows("yuki-akari-dark");
	const pressed = (id: string) => option(id).getAttribute("aria-pressed");
	assert.equal(pressed("yuki-akari"), "true");
	await page.user.click(option("yama-budo"));
	await waitFor(() =>
		assert.deepEqual(
			sets()
				.map((set) => (set as { value: string }).value)
				.sort(),
			["yama-budo-dark", "yama-budo-light"],
		),
	);
	await waitFor(() => assert.deepEqual(["yama-budo", "yuki-akari"].map(pressed), ["true", "false"]));
	option("yama-budo").blur();
	await page.user.hover(document.querySelector("[data-themes-tint]")!);
	await shows("yama-budo-dark");
	await setPreference(page, Theme, "light");
	await shows("yama-budo-light");
	await page.user.click(option("yuki-akari-light"));
	await shows("yuki-akari-light");
	await waitFor(() => assert.equal(pressed("yama-budo"), "false", "one side alone is not the pair"));
	assert.equal(pressed("yama-budo-dark"), "true");
});

it("puts a pair on from the command menu", async () => {
	await opened();
	page.render(<p />);
	await shows("yuki-akari-dark");
	await openSwitcher();
	await page.user.keyboard("{ArrowDown}{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	assert.equal(sets().length, 2);
	await shows("yama-budo-dark");
	await setPreference(page, Theme, "light");
	await shows("yama-budo-light");
});

it("changes the paper and keeps the ink, each theme remembering its own, also in the next page's first frame", async () => {
	await opened();
	await setPreference(page, Theme, "light");
	page.render(<ThemesSection />);
	await shows("yuki-akari-light");
	const ink = () => root().style.getPropertyValue("--semantic-color-text-link");
	const before = ink();
	await page.user.click(option("cream"));
	await waitFor(() => assert.equal(canvas(), "#edead9"));
	assert.equal(ink(), before);
	assert.deepEqual(sets().slice(1), [{ version: 1, value: { "yuki-akari-light": "cream" } }]);
	await waitFor(() => assert.equal(option("cream").getAttribute("aria-pressed"), "true"));
	option("cream").blur();
	// A new season comes on its own paper, and the old one is as it was left.
	await page.user.click(option("yama-budo"));
	await shows("yama-budo-light");
	await page.user.click(option("rose"));
	await waitFor(() => assert.equal(canvas(), "#f3edea"));
	await page.user.click(option("yuki-akari"));
	await waitFor(() => assert.equal(canvas(), "#edead9"));
	assert.equal(ink(), before);
	// The first frame is kept once the choice is saved.
	const kept = () => JSON.parse(localStorage.getItem("ronsanzone.themes.first-paint")!).choice.light;
	await waitFor(() => assert.equal(kept(), "yuki-akari-light"));
	await closePage();
	new Function(HEAD_SCRIPT)();
	assert.equal(canvas(), "#edead9");
});

it("tries papers on from the command menu", async () => {
	await opened();
	await setPreference(page, Theme, "light");
	page.render(<p />);
	await shows("yuki-akari-light");
	await openSwitcher("change pa", "Change Paper…");
	await page.user.keyboard("{ArrowDown}");
	await waitFor(() => assert.equal(canvas(), "#f0efec"));
	await page.user.keyboard("{Escape}");
	await shows("yuki-akari-light");
	await openSwitcher("change pa", "Change Paper…");
	await page.user.keyboard("{ArrowDown}{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-themes-switcher]") === null));
	assert.deepEqual(sets().slice(1), [{ version: 1, value: { "yuki-akari-light": "cotton" } }]);
	assert.equal(canvas(), "#f0efec");
	await setPreference(page, Papers, {});
	await shows("yuki-akari-light");
});
