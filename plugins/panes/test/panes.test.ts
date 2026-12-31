// The icons and Pi's keys for its panes, on a real server and in a real browser. It rests on Pi's own attributes and
// commands, so a Pi update that renames one fails here. Runs only with `CHROMIUM_BIN`.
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

/** An answer of several screens. */
const LONG = Array.from(
	{ length: 30 },
	(_, n) => `Line ${n}. ${"The boat leaves when the board says so. ".repeat(4)}`,
).join("\n\n");

let folder: string;
let page: OpenedPage;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const see = <T>(expression: string) => page.browser.evaluate<T>(expression);
async function when(what: string, expression: string): Promise<void> {
	for (let n = 0; n < 100; n++) {
		if (await see<boolean>(`Boolean(${expression})`)) return;
		await pause(50);
	}
	throw new Error(`never: ${what}`);
}
async function key(code: string, name: string, number: number, modifiers = 0): Promise<void> {
	for (const type of ["keyDown", "keyUp"])
		await page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: name,
			code,
			windowsVirtualKeyCode: number,
			modifiers,
		});
	await pause(60);
}
/** Pi's first step, `mod+;`, then the second. */
async function pis(...second: [code: string, name: string, number: number]): Promise<void> {
	await key("Semicolon", ";", 186, process.platform === "darwin" ? 4 : 2);
	await key(...second);
}
const ZOOM = ["KeyZ", "z", 90] as const;
const GROUPS = `[...document.querySelectorAll("[data-pane-group]")]`;
const ZOOMED = `document.querySelector("[data-pane-group][data-zoomed]")`;
const SIDEBAR = `document.querySelector("[data-coding-sidebar]").checkVisibility()`;
const ICONS = `document.querySelector("[data-pane-group][data-focused]").querySelectorAll("[data-panes-act]")`;
const act = (name: string) =>
	see(`document.querySelector('[data-pane-group][data-focused] [data-panes-act="${name}"]').click()`);
const choose = async (title: string) => {
	const item = `[...document.querySelectorAll("[role=menuitem]")].find((e) => e.innerText.trim() === "${title}")`;
	await when(`the choice ${title}`, item);
	await see(`${item}.click()`);
};

describe("the panes of a session", BROWSER, () => {
	before(async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "panes-")));
		const copy = join(folder, "plugin");
		await mkdir(copy);
		for (const name of await readdir(ROOT))
			if (/\.(tsx?|json|css|svg|md)$/.test(name)) await cp(join(ROOT, name), join(copy, name));
		page = await openPage(
			{
				plugins: [copy, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: { width: 1440, height: 900, phone: false },
				colorScheme: "light",
			},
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
		const provider = await testModelProvider(
			page.server,
			{ workspace: made.home, by: page.as, script: [LONG] },
			context,
		);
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
		await client.root(async (ctx) => {
			const conversation = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
			await withTicks(conversation, "send")!.submit(
				{ parts: ["Tell me"], whenBusy: "steer", requestId: uuidv7() },
				ctx,
			);
			const feed = withTicks(conversation, "read")!;
			await until(feed.view, (view) => JSON.stringify(view).includes("Line 29."), within("an answer", ctx));
		}, context);
		await page.browser.open(`${page.origin}/w/${made.pi}/${made.home}/${session}`);
		await when("the icons", `document.querySelector("[data-pane-group][data-focused] [data-panes-act]")`);
	});
	after(async () => {
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("keeps the line one reads as a view opens beside the chat, and as it closes again", async () => {
		const chat = `document.querySelector("[data-transcript-scroller]")`;
		const line = (n: number) =>
			see<number>(
				`Math.round([...${chat}.querySelectorAll("p")].find((e) => e.innerText.startsWith("Line ${n}.")).getBoundingClientRect().top - ${chat}.getBoundingClientRect().top)`,
			);
		const wheel = async (by: number) => {
			await page.browser.call("Input.dispatchMouseEvent", {
				type: "mouseWheel",
				x: 800,
				y: 400,
				deltaX: 0,
				deltaY: by,
			});
			await pause(500);
		};
		await when("the chat's end", `${chat}?.querySelectorAll("p").length > 29`);
		await pause(300);
		await wheel((await line(12)) - 10);
		const read = await line(12);
		assert.ok(read > -5 && read < 40, `line 12 at ${read}`);
		await act("split-right");
		await choose("Files");
		await when("a pane at the right", `${GROUPS}.length === 2`);
		await pause(600);
		assert.ok(Math.abs((await line(12)) - read) <= 1, `line 12 from ${read} to ${await line(12)}`);
		// Read on to the end with the view open: closing it leads to no place from before.
		await wheel(20_000);
		await see(`document.querySelector("[data-pane-close]").click()`);
		await when("the chat alone", `${GROUPS}.length === 1`);
		await pause(900);
		const left = await see<number>(`${chat}.scrollHeight - ${chat}.clientHeight - ${chat}.scrollTop`);
		assert.ok(left <= 4, `${left} px from the end`);
	});

	it("keeps it too where a split leads the new view through the chat's own pane", async () => {
		const chat = `document.querySelector("[data-transcript-scroller]")`;
		const line = () =>
			see<number>(
				`Math.round([...${chat}.querySelectorAll("p")].find((e) => e.innerText.startsWith("Line 12."))?.getBoundingClientRect().top ?? -9999)`,
			);
		await page.browser.call("Input.dispatchMouseEvent", {
			type: "mouseWheel",
			x: 800,
			y: 400,
			deltaX: 0,
			deltaY: (await line()) - 100,
		});
		await pause(500);
		const read = await line();
		assert.ok(read > 0 && read < 300, `line 12 at ${read}`);
		await act("split-down");
		await choose("Files");
		await when("a pane below", `${GROUPS}.length === 2`);
		await pause(700);
		assert.ok(Math.abs((await line()) - read) <= 1, `line 12 from ${read} to ${await line()}`);
		await see(`document.querySelector("[data-pane-close]").click()`);
		await when("the chat alone", `${GROUPS}.length === 1`);
		await pause(500);
	});

	it("leaves the caret and a selection where one writes as a view closes, and nothing where one doesn't", async () => {
		const box = `document.querySelector("[data-composer-field] [contenteditable]")`;
		const type = (text: string) => page.browser.call("Input.insertText", { text });
		const words = () => see<string>(`${box}.innerText.trim()`);
		const opened = async () => {
			await act("split-right");
			await choose("Files");
			await when("a pane at the right", `${GROUPS}.length === 2`);
			await pause(500);
		};
		// As an agent's or another window's: no press moves the focus.
		const closed = async () => {
			await see(`[...document.querySelectorAll("[data-pane-close]")].at(-1).click()`);
			await when("the chat alone", `${GROUPS}.length === 1`);
		};
		await opened();
		await see(`${box}.focus()`);
		await type("the bat");
		await key("ArrowLeft", "ArrowLeft", 37);
		await key("ArrowLeft", "ArrowLeft", 37);
		await closed();
		await type("o");
		assert.equal(await words(), "the boat");
		await opened();
		await see(`${box}.focus()`);
		await key("Home", "Home", 36);
		await key("End", "End", 35, 8);
		await pause(100);
		await closed();
		await type("gone");
		assert.equal(await words(), "gone");
		await opened();
		await see(`${box}.focus()`);
		await see(`${box}.blur()`);
		await pause(50);
		await closed();
		await pause(100);
		const taken = await see<boolean>(`${box}.contains(document.activeElement)`);
		assert.equal(taken, false);
		await see(`${box}.focus()`);
		await key("Home", "Home", 36);
		await key("End", "End", 35, 8);
		await key("Backspace", "Backspace", 8);
	});

	it("writes no pane key into the message, and leads the caret there with one that goes to the chat", async () => {
		const box = `document.querySelector("[data-composer-field] [contenteditable]")`;
		const words = () => see<string>(`${box}.innerText.trim()`);
		// With its text, as a real press has it: what nobody takes is written.
		const write = async (code: string, name: string, number: number) => {
			const key = { key: name, code, windowsVirtualKeyCode: number };
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", text: name, ...key });
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
		};
		const pane = () => key("Semicolon", ";", 186, process.platform === "darwin" ? 4 : 2);
		await see(`${box}.focus()`);
		await pane();
		await write("BracketLeft", "[", 219);
		await pane();
		await write("Digit1", "1", 49);
		await pause(100);
		assert.equal(await words(), "");
		await write("BracketLeft", "[", 219);
		await write("Digit1", "1", 49);
		await pause(100);
		assert.equal(await words(), "[1");
		await act("split-right");
		await choose("Files");
		await when("a pane at the right", `${GROUPS}.length === 2`);
		await pause(500);
		const there = await see<boolean>(`${box}.contains(document.activeElement)`);
		assert.equal(there, false);
		await pis("ArrowLeft", "ArrowLeft", 37);
		await write("KeyA", "a", 65);
		await pause(100);
		assert.equal(await words(), "[1a");
		for (let n = 0; n < 3; n++) await key("Backspace", "Backspace", 8);
		await see(`[...document.querySelectorAll("[data-pane-close]")].at(-1).click()`);
		await when("the chat alone", `${GROUPS}.length === 1`);
		await pause(500);
	});

	it("keeps it where another pane was zoomed and one presses the way back, also while it still moves", async () => {
		const chat = `document.querySelector("[data-transcript-scroller]")`;
		const end = () => see<number>(`Math.round(${chat}.scrollHeight - ${chat}.clientHeight - ${chat}.scrollTop)`);
		// A real press: Pi takes one made while the chat is out of sight for its reader's.
		const press = async (selector: string) => {
			const at = await see<{ x: number; y: number }>(
				`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
			);
			for (const type of ["mousePressed", "mouseReleased"])
				await page.browser.call("Input.dispatchMouseEvent", {
					type,
					...at,
					button: "left",
					buttons: 1,
					clickCount: 1,
				});
		};
		await act("split-right");
		await choose("Files");
		await when("a pane at the right", `${GROUPS}.length === 2`);
		await pause(500);
		const wheel = { type: "mouseWheel", x: 500, y: 400, deltaX: 0, deltaY: -900 };
		await page.browser.call("Input.dispatchMouseEvent", wheel);
		await pause(500);
		const read = await end();
		assert.ok(read > 500, `${read} from the end`);
		await press('[data-pane-group][data-focused] [data-panes-act="zoom"]');
		await when("the zoom", ZOOMED);
		await pause(120);
		await press("[data-lit]");
		await when("the way back, pressed early", `!${ZOOMED}`);
		await pause(600);
		assert.ok(Math.abs((await end()) - read) <= 1, `from ${read} to ${await end()} from the end`);
		assert.equal(await see(SIDEBAR), true);
		await see(`document.querySelector("[data-pane-close]").click()`);
		await when("the chat alone", `${GROUPS}.length === 1`);
		await pause(500);
	});

	it("asks what to open when a pane with one tab is split, by icon and by key", async () => {
		await act("split-right");
		await choose("Files");
		await when("a pane at the right", `${GROUPS}.length === 2`);
		assert.ok(
			await see(`(([a, b]) => b.left > a.left && b.top === a.top)(${GROUPS}.map((e) => e.getBoundingClientRect()))`),
		);
		await pause(400);
		await pis("Minus", "-", 189);
		await choose("Terminals");
		await when("a pane below", `${GROUPS}.length === 3`);
		const [chat, files, terminals] = (await see<string>(
			`JSON.stringify(["Chat", "Files", "Terminals"].map((name) => { const r = ${GROUPS}.find((g) => g.querySelector("[data-pane-tab]").innerText.trim() === name).getBoundingClientRect(); return [r.left, r.top]; }))`,
		).then(JSON.parse)) as [number, number][];
		assert.equal(terminals![0], files![0]);
		assert.ok(terminals![1] > files![1]);
		assert.ok(chat![0] < files![0]);
	});

	it("zooms by icon and by key alike, over the sidebar, and back", async () => {
		// Each movement lays a shield over the page and takes it away again.
		await see(
			`(() => { window.moves = 0; new MutationObserver((all) => { for (const { addedNodes } of all) for (const node of addedNodes) if (node.nodeType === 1 && node.hasAttribute("data-panes-shield")) window.moves++; }).observe(document.body, { childList: true }); })()`,
		);
		const places = `JSON.stringify(${GROUPS}.map((g) => [g, ...g.children].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); })))`;
		const before = await see<string>(places);
		// The empty sheet under the pane goes with it: their corners are one, at any moment.
		await see(
			`(() => { window.apart = 0; const look = () => { const page = document.querySelector("[data-panes-sheet]")?.firstElementChild, group = document.querySelector("[data-panes-growing]"); if (page && group) { const a = page.getBoundingClientRect(), b = group.querySelector("[data-pane-tabs]").getBoundingClientRect(); window.apart = Math.max(window.apart, Math.abs(a.x - b.x), Math.abs(a.y - b.y)); } requestAnimationFrame(look); }; look(); })()`,
		);
		await act("zoom");
		await when("the zoom", ZOOMED);
		// It stays until the pane has covered it.
		await when("the sidebar gone", `!${SIDEBAR}`);
		await pause(450);
		await pis(...ZOOM);
		await when("the way back", `!${ZOOMED}`);
		assert.equal(await see(SIDEBAR), true);
		await pause(450);
		await pis(...ZOOM);
		await when("the zoom by key", ZOOMED);
		await pause(450);
		assert.equal(await see("window.moves"), 3);
		await act("zoom");
		await when("the way back by icon", `!${ZOOMED}`);
		await pause(450);
		assert.equal(await see<string>(places), before);
		assert.ok((await see<number>("window.apart")) <= 1, `${await see("window.apart")} apart`);
		const left = `[...document.querySelectorAll("[data-panes-sheet], [data-panes-shield], [data-panes-covered], [data-panes-growing]")].length + [...document.querySelectorAll("[data-coding-app] [style]")].filter((e) => e.getAttribute("style").includes("!important")).length`;
		assert.equal(await see(left), 0);
	});

	it("leaves all that a growing pane covers where it is until it has, stacked panes and the lines between too", async () => {
		// Files is over Terminals: from the chat both are the neighbours. Terminals is the one in use before and after.
		await pis("ArrowLeft", "ArrowLeft", 37);
		await when(
			"the chat in use",
			`document.querySelector("[data-pane-group][data-focused] [data-transcript-scroller]")`,
		);
		await pause(300);
		await see(`(() => {
			const at = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); };
			const parts = [...document.querySelectorAll("[data-pane-group]:not([data-focused])")].flatMap((g) => [g, ...g.children, ...g.querySelectorAll("[data-pane-tab], [data-panes-controls]")]).map((e) => [e, at(e)]);
			const lines = [...document.querySelectorAll("[data-pane-divider]")].map(at);
			window.watched = [parts.length, lines.length];
			window.moved = [];
			window.frames = 0;
			window.cut = [];
			const look = () => {
				const growing = document.querySelector("[data-panes-growing]");
				if (growing) {
					window.frames++;
					// Cut off at the right and below only: at its corner the cut trails, and takes the tab's name with it.
					const { clipPath } = getComputedStyle(growing);
					if (clipPath !== "none") window.cut.push(clipPath);
					for (const [e, was] of parts) if (at(e) !== was) window.moved.push(Object.keys(e.dataset)[0] + " " + was + " > " + at(e));
					const now = [...document.querySelectorAll("[data-pane-divider], [data-panes-line]")].map(at);
					for (const line of lines) if (!now.includes(line)) window.moved.push("line " + line);
				}
				window.look = requestAnimationFrame(look);
			};
			look();
		})()`);
		await pis(...ZOOM);
		await when("the zoom", ZOOMED);
		await when("rest", `!document.querySelector("[data-panes-growing]")`);
		await see("cancelAnimationFrame(window.look)");
		assert.deepEqual(await see("window.watched"), [10, 2]);
		assert.ok((await see<number>("window.frames")) > 5);
		assert.deepEqual(await see("[...new Set(window.moved)]"), []);
		const cut = await see<string[]>("window.cut");
		assert.ok(cut.length > 0);
		for (const inset of cut) assert.match(inset, /^inset\(-\S+ \S+ \S+ -\S+\)$/);
		await pis(...ZOOM);
		await when("the way back", `!${ZOOMED}`);
		await pause(500);
		await pis("ArrowRight", "ArrowRight", 39);
		await pause(300);
		await pis("ArrowDown", "ArrowDown", 40);
		await pause(300);
	});

	it("stands still for a person who wants less motion", async () => {
		await page.browser.call("Emulation.setEmulatedMedia", {
			features: [{ name: "prefers-reduced-motion", value: "reduce" }],
		});
		await see("window.moves = 0");
		await pis(...ZOOM);
		await when("the zoom", ZOOMED);
		await pis(...ZOOM);
		await when("the way back", `!${ZOOMED}`);
		assert.equal(await see("window.moves"), 0);
	});

	it("shows the icons on the pane in use, in one line with a view's own", async () => {
		const shown = `${GROUPS}.map((g) => getComputedStyle(g.querySelector("[data-panes-act]")).opacity)`;
		assert.deepEqual((await see<string[]>(shown)).sort(), ["0", "0", "1"]);
		assert.equal(await see(`${ICONS}.length`), 3);
		const middle = await see<number>(
			`(() => { const g = document.querySelector("[data-pane-group][data-focused]"), r = [...${ICONS}].at(-1).getBoundingClientRect(); return g.getBoundingClientRect().right - r.left - r.width / 2; })()`,
		);
		assert.equal(middle, 32);
	});

	it("has one row on a phone, with the way to the sidebar, and says what Pi has to say without moving the page", async () => {
		await page.browser.size({ width: 402, height: 874, phone: true });
		await when("the phone's row", `document.querySelector("[data-panes-rail]")`);
		const top = `document.querySelector("[data-coding-strip-body]:not([hidden])").getBoundingClientRect().top`;
		const title = `document.querySelector("[data-title-bar]").checkVisibility()`;
		assert.equal(await see(top), 44);
		assert.equal(await see(title), false);
		assert.equal(await see(`document.querySelectorAll("[data-panes-act]").length`), 0);
		await see(
			`document.querySelector("[data-title-bar-slot=end]").append(Object.assign(document.createElement("span"), { id: "said", textContent: "Offline" })); document.querySelector("#said").dataset.connection = ""`,
		);
		assert.equal(await see(title), true);
		assert.equal(await see(top), 44);
		await see(`document.querySelector("#said").remove()`);
		await see(`document.querySelector("[data-panes-rail]").click()`);
		const sidebar = `document.querySelector("[role=dialog] [data-coding-rail-scroll]")?.checkVisibility()`;
		await when("the sidebar", sidebar);
		await key("Escape", "Escape", 27);
		await when("the sidebar gone", `!(${sidebar})`);
	});

	it("lets the bars go while one reads, only once the finger is up and the scroll at rest, and moves no word", async () => {
		await see(`document.querySelector('[data-coding-chip="transcript"] button').click()`);
		await when("the chat", `document.querySelector("[data-transcript-scroller]")?.clientHeight > 0`);
		await pause(600);
		const touch = (type: string, y?: number) =>
			page.browser.call("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 150, y }] });
		const drag = async (from: number, to: number) => {
			await touch("touchStart", from);
			for (let step = 1; step <= 10; step++) {
				await touch("touchMove", from + ((to - from) * step) / 10);
				await pause(16);
			}
		};
		const reading = `document.documentElement.hasAttribute("data-panes-reading")`;
		const seen = (selector: string) =>
			see<boolean>(`document.querySelector("${selector}").checkVisibility({ visibilityProperty: true })`);
		const word = `(() => { const p = [...document.querySelectorAll("[data-transcript-scroller] p")].find((e) => e.getBoundingClientRect().top > 200); return [p.innerText.slice(0, 8), Math.round(p.getBoundingClientRect().top), document.querySelector("[data-transcript-scroller]").clientHeight].join(" "); })()`;
		await drag(200, 760);
		await pause(400);
		assert.equal(await see(reading), false);
		const before = await see(word);
		await touch("touchEnd");
		await when("the bars gone", reading);
		await pause(450);
		assert.equal(await see(word), before);
		assert.deepEqual(
			[await seen("[data-composer-field]"), await seen("[data-coding-strip]"), await seen("[data-panes-pill]")],
			[false, false, true],
		);
		// The box slid away leaves nothing around the chat to scroll; it once did, and a flick at the chat's end moved that.
		const around = `(() => { const out = []; for (let e = document.querySelector("[data-transcript-scroller]").parentElement; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) out.push(e.outerHTML.slice(0, 80)); return out.join(); })()`;
		assert.equal(await see(around), "");
		await see(`document.querySelector("[data-panes-write]").click()`);
		await when("the message box", `!${reading} && document.activeElement?.closest("[data-composer]")`);
		await see("document.activeElement.blur()");
		assert.equal(await see(word), before);
		for (let flick = 0; flick < 9; flick++) {
			await drag(760, 200);
			await touch("touchEnd");
			await pause(60);
		}
		await pause(900);
		assert.equal(await see(reading), false);
		assert.equal(await seen("[data-composer-field]"), true);
	});

	it("gives each open pane a button where Duo keeps a place, and closes one from it", async () => {
		// Duo's strip; here an element stands in for it.
		await see(
			`document.body.append(Object.assign(document.createElement("div"), { id: "duo" })); document.querySelector("#duo").dataset.panesPlace = ""`,
		);
		const names = `[...document.querySelectorAll("#duo button")].map((e) => e.getAttribute("aria-label") + (e.getAttribute("aria-current") === "true" ? "*" : "")).join()`;
		await when("three buttons", `document.querySelectorAll("#duo button").length === 3`);
		assert.equal(await see(`document.querySelector("[data-panes-rail]") === null`), true);
		const go = (name: string) => see(`document.querySelector('#duo button[aria-label="${name}"]').click()`);
		await go("Files");
		await when("the files", `${names} === "Chat,Files*,Terminals"`);
		await go("Files");
		await when("its card", `document.querySelector("[data-panes-card]")`);
		await see(`document.querySelector("[data-panes-card] button").click()`);
		await when("the files closed", `document.querySelectorAll("#duo button").length === 2`);
		assert.equal((await see<string>(names)).includes("Files"), false);
	});
});
