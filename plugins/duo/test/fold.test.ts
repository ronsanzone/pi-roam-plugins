// The page on a real server, in a real browser, as the phone closes and opens: the reader's place, the columns, the
// strip of tabs. It rests on Pi's own attributes, so a Pi update that renames one fails here. Runs only with
// `CHROMIUM_BIN`.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BROWSER = { timeout: 90_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };
/** What a home screen web app gets of the glass (iOS 27.3), 84 points at the right its safe area. */
const CLOSED = { width: 466, height: 678, phone: true };
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/27.3 Mobile/15E148";
const OPEN = { width: 951, height: 669, phone: true };

let folder: string;
let page: OpenedPage;
let address: string;

const line = (part: number, n: number) =>
	`Line ${part}.${n} ${"the boat leaves when the board says so and not before. ".repeat(3)}`;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const see = <T>(expression: string) => page.browser.evaluate<T>(expression);
async function when(what: string, expression: string): Promise<void> {
	for (let n = 0; n < 100; n++) {
		if (await see<boolean>(`Boolean(${expression})`)) return;
		await pause(50);
	}
	throw new Error(`never: ${what}`);
}
async function pose(size: typeof CLOSED): Promise<void> {
	await page.browser.size(size);
	// iOS tells the closed display's size in every pose.
	await page.browser.call("Emulation.setDeviceMetricsOverride", {
		width: size.width,
		height: size.height,
		screenWidth: 466,
		screenHeight: 678,
		deviceScaleFactor: 1,
		mobile: true,
	});
	await page.browser.call("Emulation.setSafeAreaInsetsOverride", {
		insets: { top: 0, right: 84, bottom: 34, left: 0 },
	});
	await pause(600);
}
const close = () => pose(CLOSED);
const open = () => pose(OPEN);
const TOP = `[...document.querySelectorAll("[data-transcript-scroller] p")].find((e) => e.getBoundingClientRect().bottom > document.querySelector("[data-transcript-scroller]").getBoundingClientRect().top + 24)?.innerText.split(" ")[1]`;
/** Where a chat just opened comes to; until then Pi puts a scroll of ours back there. */
const AT_END = `(() => { const e = document.querySelector("[data-transcript-scroller]"); return e.scrollHeight - e.clientHeight - e.scrollTop < 8; })()`;
/** Whether nothing to read or press lies under the clock, CLOCK points of the strip. */
const CLEAR = `[...document.querySelectorAll("a, button, p, h1, [role=textbox]")].every((e) => { const r = e.getBoundingClientRect(); return !e.checkVisibility() || r.width <= 1 || r.right <= innerWidth - 84 + 1 || r.top >= CLOCK; })`;
const WIDE = `document.querySelector("[data-coding-rail-collapse]")?.getAttribute("aria-expanded") === "true"`;

describe("the page on an iPhone Duo", BROWSER, () => {
	before(async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "duo-")));
		const copy = join(folder, "plugin");
		await mkdir(copy);
		for (const name of await readdir(ROOT))
			if (/\.(tsx?|json|css|svg|md)$/.test(name)) await cp(join(ROOT, name), join(copy, name));
		page = await openPage(
			{ plugins: [copy, TEST_MODEL_PROVIDER], as: owner, viewport: CLOSED, colorScheme: "light" },
			context,
		);
		const by = { kind: "person", person: page.as.person } as const;
		const made = await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const input = { folder: ids.folder(folder) };
			const pi = await things.pi({}, ctx);
			return {
				pi,
				home: (await makeWorkspace(things, Project, { workspace: pi, name: "Harbor", input, by }, ctx)).workspace,
			};
		}, context);
		const script = [1, 2, 3, 4].map((part) => Array.from({ length: 9 }, (_, n) => line(part, n + 1)).join("\n\n"));
		const provider = await testModelProvider(page.server, { workspace: made.home, by: page.as, script }, context);
		const session = (await page.server.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{
							workspace: made.home as WorkspaceId,
							name: "Notes",
							input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
							by,
						},
						ctx,
					)
				).workspace,
			context,
		)) as unknown as SessionId;
		const client = await page.server.client(page.as, context);
		for (let part = 1; part <= 4; part++)
			await client.root(async (ctx) => {
				const conversation = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
				await withTicks(conversation, "send")!.submit(
					{ parts: [`Part ${part}`], whenBusy: "steer", requestId: uuidv7() },
					ctx,
				);
				const feed = withTicks(conversation, "read")!;
				await until(feed.view, (view) => JSON.stringify(view).includes(`Line ${part}.9`), within("an answer", ctx));
			}, context);
		address = `${page.origin}/w/${made.pi}/${made.home}/${session}`;
		await page.browser.call("Emulation.setUserAgentOverride", { userAgent: IPHONE });
		await close();
		await page.browser.open(address);
		await when("the conversation", TOP);
		await when("its end", AT_END);
	});
	after(async () => {
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("keeps the line being read at the top as the phone opens and closes", async () => {
		await see(
			`(() => { const e = document.querySelector("[data-transcript-scroller]"); e.scrollTop = e.scrollHeight - e.clientHeight - 2600; })()`,
		);
		await pause(500);
		const read = await see<string>(TOP);
		assert.match(read, /^[1-3]\./);
		for (const [name, turn] of [
			["open", open],
			["closed", close],
			["open", open],
			["closed", close],
		] as const) {
			await turn();
			assert.equal(await see<string>(TOP), read, name);
		}
	});

	it("stays at the end for a reader who was there", async () => {
		await see(
			`(() => { const e = document.querySelector("[data-transcript-scroller]"); e.scrollTop = e.scrollHeight; })()`,
		);
		await pause(300);
		await open();
		await when("the end", AT_END);
		await close();
	});

	it("has no tabs for Chat alone, and its buttons below the clock", async () => {
		const tabs = await see<boolean>(`document.querySelector("[data-coding-strip]")?.checkVisibility() ?? false`);
		assert.equal(tabs, false);
		await when("three buttons", `document.querySelectorAll("[data-duo-bar] button").length === 3`);
		assert.equal(await see<boolean>(CLEAR.replace("CLOCK", "174")), true);
		await open();
		await when("the same open", `document.querySelectorAll("[data-duo-bar] button").length === 3`);
		assert.equal(await see<boolean>(CLEAR.replace("CLOCK", "124")), true);
		await close();
	});

	it("stands in one line under the clock, the bot at the foot until a keyboard takes the room, then gives way from below", async () => {
		// The Bots plugin fills the last place; here something stands in for it.
		await see(
			`document.querySelector("[data-bot-place]").append(Object.assign(document.createElement("div"), { style: "height:44px" }))`,
		);
		const groups = `[...document.querySelectorAll("[data-duo-bar] > *")].filter((e) => e.getClientRects().length > 0).map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.height, r.width, innerWidth - (r.left + r.right) / 2].join(" "); })`;
		const stack = (top: number, seen: number, bot = top + 148) =>
			[top, top + 52, bot].slice(0, seen).map((at, n) => `${at} ${n === 1 ? 88 : 44} 44 48`);
		assert.deepEqual(await see(groups), stack(176, 3, 592));
		await open();
		assert.deepEqual(await see(groups), stack(124, 3, 583));
		for (const [height, seen] of [
			[317, 3],
			[300, 2],
			[250, 1],
		] as const) {
			await pose({ ...OPEN, height });
			assert.deepEqual(await see(groups), stack(124, seen), `${height}`);
		}
		// Once the app was away iOS keeps 82 points free above the page: the column keeps its place on the glass. The
		// page's own height counts, whatever `visualViewport` says (measured on his phone, iOS 27.3).
		await pose(OPEN);
		await pose({ ...OPEN, height: 587 });
		await when("the points above", `document.documentElement.style.getPropertyValue("--duo-up") === "82px"`);
		assert.deepEqual(await see(groups), stack(42, 3, 501));
		await see(`Object.defineProperty(visualViewport, "height", { configurable: true, value: 317 })`);
		await pose({ ...OPEN, height: 235 });
		assert.deepEqual(await see(groups), stack(42, 3));
		await pose({ ...OPEN, height: 200 });
		assert.deepEqual(await see(groups), stack(42, 2));
		await see("delete visualViewport.height");
		await pose(OPEN);
		await when("the page whole", `document.documentElement.style.getPropertyValue("--duo-up") === "0px"`);
		assert.deepEqual(await see(groups), stack(124, 3, 583));
		await see(`document.querySelector("[data-bot-place]").replaceChildren()`);
	});

	it("keeps a place for the open panes' buttons, up to five, that goes after the bot and before the chat's", async () => {
		// The Panes plugin fills it; here copies of a button stand in for its own.
		const fill = (count: number) =>
			see(
				`document.querySelector("[data-panes-place]").replaceChildren(...Array.from({ length: ${count} }, () => document.querySelector("[data-duo-bar] [data-icon-button]").cloneNode())); document.querySelector("[data-bot-place]").replaceChildren(Object.assign(document.createElement("div"), { style: "height:44px" }))`,
			);
		const names = `[...document.querySelectorAll("[data-duo-bar] > *")].filter((e) => e.getClientRects().length > 0).map((e) => (e.matches("[data-panes-place]") ? "panes " : e.matches("[data-bot-place]") ? "bot " : e.childElementCount > 1 ? "chat " : "sidebar ") + e.getBoundingClientRect().top).join(", ")`;
		await close();
		await fill(5);
		await when("all four", `${names} === "sidebar 176, chat 228, panes 324, bot 592"`);
		for (const [height, count, seen] of [
			[560, 5, "sidebar 176, chat 228, panes 324"],
			[460, 3, "sidebar 176, chat 228, panes 324"],
			[326, 2, "sidebar 176, chat 228"],
			[250, 2, "sidebar 176"],
		] as const) {
			await fill(count);
			await pose({ ...CLOSED, height });
			assert.equal(await see(names), seen, `${height}`);
		}
		await see(
			`for (const e of document.querySelectorAll("[data-panes-place], [data-bot-place]")) e.replaceChildren()`,
		);
		await close();
	});

	it("gives the height to the chat while the keyboard is up, and takes back iOS's push", async () => {
		const field = `document.querySelector("[data-composer-field] [contenteditable]")`;
		const box = `(() => { const r = document.querySelector("[data-composer-field]").getBoundingClientRect(); return [Math.round(r.height), innerHeight - Math.round(r.bottom)].join(" "); })()`;
		await pose(OPEN);
		const rest = await see<string>(box);
		await see(`${field}.focus()`);
		await pose({ ...OPEN, height: 317 });
		await when("the keyboard", `document.documentElement.hasAttribute("data-duo-keyboard")`);
		// One line, right on the keyboard.
		assert.equal(await see(box), "46 6");
		await see(
			`(() => { const s = new CSSStyleSheet(); s.replaceSync(":root { height: 445px !important }"); document.adoptedStyleSheets = [s]; scrollTo(0, 128); })()`,
		);
		assert.equal(await see("scrollY"), 128);
		await see(`visualViewport.dispatchEvent(new Event("resize"))`);
		await when("the page at its top", "scrollY === 0");
		await see(`document.adoptedStyleSheets = []; ${field}.blur()`);
		await pose(OPEN);
		await when("the keyboard gone", `!document.documentElement.hasAttribute("data-duo-keyboard")`);
		assert.equal(await see(box), rest);
		await close();
	});

	it("says behind ⋯ what stood under the message box", async () => {
		await see(`document.querySelectorAll("[data-duo-bar] button")[2].click()`);
		await when(
			"the model",
			`document.querySelector("[data-duo-panel] [data-providers-model-trigger]")?.checkVisibility()`,
		);
		await when(
			"what it used",
			`document.querySelector("[data-duo-panel] [data-composer-figures]")?.checkVisibility()`,
		);
		await see(`document.querySelectorAll("[data-duo-bar] button")[2].click()`);
		await when("it closed", `document.querySelector("[data-duo-panel]") === null`);
	});

	it("shows a view in the sidebar's place, meeting the chat at the fold, and gives the place back", async () => {
		await open();
		assert.equal(await see(WIDE), true);
		await page.browser.open(`${address}/-/~side/pi.files.pane`);
		await when("the sidebar away", `document.querySelector("[data-coding-rail-collapse]") && !(${WIDE})`);
		await when(
			"the fold",
			`Math.abs(document.querySelector("[data-pane-divider]").getBoundingClientRect().x - 475.5) <= 1`,
		);
		await see(`document.querySelector('[data-pane-tabs] button[aria-label^="Close"]')?.click()`);
		await when("the sidebar back", WIDE);
	});

	it("closed, has nothing on top once the panes have their buttons, and never moves for what Pi has to say", async () => {
		await close();
		const row = (selector: string) =>
			see(
				`(() => { const e = document.querySelector("${selector}"); if (!e?.checkVisibility()) return null; const r = e.getBoundingClientRect(); return [r.top, r.bottom].map(Math.round).join("-"); })()`,
			);
		const rows = async () => [
			await row("[data-title-bar]"),
			await row("[data-coding-strip]"),
			await row("[data-transcript-scroller]"),
			await row("[data-coding-view]"),
		];
		const say = () =>
			see(
				`document.querySelector("[data-title-bar-slot=end]").append(Object.assign(document.createElement("span"), { id: "said", textContent: "Offline" })); document.querySelector("#said").dataset.connection = ""`,
			);
		await when("the chat alone", `!document.querySelector("[data-coding-strip-views] > *")`);
		assert.deepEqual(await rows(), [null, null, "0-592", null]);
		await say();
		assert.deepEqual(await rows(), ["0-39", null, "0-592", null]);
		await page.browser.open(`${address}/-/~side/pi.files.pane`);
		await when("the view", `document.querySelector("[data-coding-view]")`);
		// Without the panes' buttons the tabs are the only way back to the chat.
		assert.deepEqual(await rows(), [null, "0-40", null, "40-644"]);
		await see(`document.querySelector("[data-panes-place]").append(document.createElement("button"))`);
		assert.deepEqual(await rows(), [null, null, null, "12-644"]);
		await say();
		assert.deepEqual(await rows(), ["0-39", null, null, "12-644"]);
		assert.ok(await see(`document.querySelector("#said").getBoundingClientRect().right <= innerWidth - 84`));
		await page.browser.open(address);
		await when("the conversation", TOP);
	});

	it("does nothing on another iPhone", async () => {
		await page.browser.call("Emulation.setDeviceMetricsOverride", {
			width: 402,
			height: 874,
			screenWidth: 402,
			screenHeight: 874,
			deviceScaleFactor: 1,
			mobile: true,
		});
		await page.browser.open(address);
		await when("the conversation", TOP);
		const marks = await see<string>(
			`[document.documentElement, ...document.querySelectorAll("*")].flatMap((e) => e.getAttributeNames()).filter((n) => n.startsWith("data-duo")).join()`,
		);
		assert.equal(marks, "");
		const footer = await see<boolean>(`document.querySelector("[data-composer-footer]").checkVisibility()`);
		assert.equal(footer, true);
	});
});
