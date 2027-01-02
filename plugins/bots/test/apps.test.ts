// A bot's apps as a person uses them, in a real browser on a real server: a widget with saved data moves from a chat to
// the bot's project, is there from every chat, and an agent of another chat still changes it. Full page: the title bar,
// the sidebar and the widget's own frame take part. Runs only with `CHROMIUM_BIN`; `BOTS_SHOTS` names a folder for
// screenshots, `BOTS_WIDGET` an HTML file to show in place of the small one.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	MyMarks,
	type SessionId,
	type ThingId,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { BotMark } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.BOTS_SHOTS;
const BROWSER = { timeout: 45_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };
const SMALL = `<!doctype html><title>List</title><ul id="l"></ul><script>pi.state.watch((s) => { l.textContent = Object.values(s).map((i) => i.title).join(", "); });</script>`;
const LIST: Record<string, JsonValue> = {
	"item:piranesi": { title: "Piranesi", kind: "book", status: "want", added: Date.now() - 3 * 864e5 },
	"item:frieren": {
		title: "Frieren",
		kind: "anime",
		status: "now",
		added: Date.now() - 9 * 864e5,
		started: Date.now(),
	},
	"item:paprika": { title: "Paprika", kind: "film", status: "want", added: Date.now() - 2 * 864e5 },
	"item:hades": { title: "Hades", kind: "game", status: "want", added: Date.now() - 864e5 },
	"item:severance": { title: "Severance", kind: "tv", status: "want", added: Date.now() },
};
const TODO = `# To-do\n\n- [ ] Renew the library card\n- [ ] Book the train for the 14th\n- [ ] Ask about the bike rack\n- [x] Water the plants\n`;

let folder: string;
let page: OpenedPage;
let bot: WorkspaceId;
let main: WorkspaceId;
let other: WorkspaceId;
let widget: ThingId;

type Scope = Parameters<Parameters<OpenedPage["server"]["host"]["root"]>[0]>[0];
const server = <R>(fn: (ctx: Scope) => Promise<R>) => page.server.host.root(fn, context);
const asOwner = async <R>(fn: (ctx: Scope) => Promise<R>): Promise<R> =>
	(await page.server.client(page.as, context)).root(fn as never, context) as Promise<R>;
const has = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true }) === true`;
/** Waits until the sheet has slid all the way up, as a press finds its rows only then: the slide starts a frame late. */
const up = async () => {
	await page.browser.wait(has("[data-bot-app]"));
	await page.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
	await page.browser.wait(`document.querySelector("[data-bot-sheet]").getAnimations().length === 0`);
};
const says = (selector: string, text: string) =>
	`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? "").includes(${JSON.stringify(text)})`;
const shot = async (name: string, wait = 900) => {
	if (SHOTS === undefined) return;
	const [width, height] = await page.browser.evaluate<[number, number]>("[innerWidth, innerHeight]");
	const metrics = { width, height, deviceScaleFactor: 2, mobile: width < 768 };
	await page.browser.call("Emulation.setDeviceMetricsOverride", metrics);
	await new Promise((resolve) => setTimeout(resolve, wait));
	await page.browser.screenshot(join(SHOTS, `${name}.png`));
};
const say = (session: WorkspaceId, text: string) =>
	asOwner(async (ctx) => {
		const conversation = await ctx.get(AgentConversation, {
			session: session as string as SessionId,
			conversation: ROOT_MAIN,
		});
		await withTicks(conversation, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
const stateOf = (workspace: WorkspaceId) =>
	asOwner(async (ctx) => {
		const held = withTicks(await ctx.get(WidgetKind.contract, { workspace, thing: widget as never }), "read")!;
		return held.widgetState.value.value as Record<string, JsonValue>;
	});

async function world(): Promise<void> {
	const by = { kind: "person", person: page.as.person } as const;
	const place = (kind: never, workspace: WorkspaceId, name: string, input: object) =>
		server(
			async (ctx) =>
				(await makeWorkspace(await ctx.get(Things, {}), kind, { workspace, name, input: input as never, by }, ctx))
					.workspace,
		);
	const pi = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	bot = await place(Project as never, pi, "Mycroft", { folder: ids.folder(folder) });
	const session = async (name: string, ...script: string[]) => {
		const provider = await testModelProvider(page.server, { workspace: bot, by: page.as, script }, context);
		return place(SessionWorkspace as never, bot, name, {
			model: { provider, model: ids.model("faux-1"), thinking: "off" },
		});
	};
	main = await session(
		"Mycroft",
		callAnswer("codemode", {
			code: `const [row] = await tools.pi__things__workspace__things({ kind: "pi__html_widgets__widget" });
await tools.pi__things__workspace__open({ thing: row.thing });
return "shown";`,
		}),
		"Here is your list.",
		"Done: the train is on your To-do for the 14th.",
	);
	other = await session(
		"Weekend",
		callAnswer("codemode", {
			code: `const [row] = await tools.pi__things__workspace__things({ kind: "pi__html_widgets__widget" });
await tools.pi__html_widgets__widget__change_state({ widget: row.thing, ops: [["s", ["item:dune"], { title: "Dune", kind: "book", status: "want", added: Date.now() }]] });
return "added";`,
		}),
		"Dune is on your Consume list.",
	);
	const html = process.env.BOTS_WIDGET === undefined ? SMALL : await readFile(process.env.BOTS_WIDGET, "utf8");
	const thing = (kind: never, workspace: WorkspaceId, name: string, input: object) =>
		server(
			async (ctx) =>
				(await makeThing(await ctx.get(Things, {}), kind, { workspace, name, input: input as never, by }, ctx))
					.thing,
		);
	// The list starts in the chat, as his does.
	widget = await thing(WidgetKind as never, main, "Consume list", { html });
	await asOwner(async (ctx) => {
		const held = withTicks(await ctx.get(WidgetKind.contract, { workspace: main, thing: widget as never }), "read")!;
		await held.changeState({ ops: Object.entries(LIST).map(([key, value]) => ["s", [key], value]) }, ctx);
	});
	await thing(DocumentKind as never, bot, "To-do", { markdown: TODO });
	await asOwner(async (ctx) => {
		await (await ctx.get(MyMarks, {})).set({ workspace: bot, row: bot, mark: BotMark.name, value: true }, ctx);
	});
}

describe("a bot's apps", () => {
	before(async () => {
		if (BROWSER.skip !== false) return;
		folder = await realpath(await mkdtemp(join(tmpdir(), "bots-page-")));
		const copy = join(folder, "plugin");
		await mkdir(copy);
		for (const name of await readdir(ROOT))
			if (/\.(tsx?|json|css|svg|md)$/.test(name)) await cp(join(ROOT, name), join(copy, name));
		if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
		page = await openPage({ plugins: [copy, TEST_MODEL_PROVIDER], as: machineOwner, viewport: PHONE }, context);
		await world();
	});
	after(async () => {
		if (BROWSER.skip !== false) return;
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("keeps a widget's data as it moves to the bot, where every chat's agent can change it", BROWSER, async () => {
		await say(main, "Show me my list.");
		await page.open(`/at/w/${main}`);
		await page.browser.wait(says("body", "Here is your list."));
		const before = await stateOf(main);
		await asOwner(async (ctx) => {
			await withTicks(await ctx.get(Workspace, { workspace: bot }), "move")!.moveThing(
				{ thing: widget, from: main },
				ctx,
			);
		});
		assert.deepEqual(await stateOf(bot), before);
		await say(other, "Put Dune on my list.");
		for (let n = 0; (await stateOf(bot))["item:dune"] === undefined; n++) {
			assert.ok(n < 200, "the other chat's agent never changed it");
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	});

	it("opens them from the bot on a phone, in its own chat, another one and an app", BROWSER, async () => {
		const b = page.browser;
		await say(main, "Put the train on my list.");
		await page.open(`/at/w/${main}`);
		await b.wait(says("body", "Done: the train"));
		await b.wait(has("button[data-bot-title]"));
		await shot("phone-1-chat");
		const tall = await b.evaluate<boolean>(
			`(() => { const { left, width, top, height } = document.querySelector("button[data-bot-title]").getBoundingClientRect(); return [top + 2, top + height - 2].every((y) => document.elementFromPoint(left + width / 2, y)?.closest("button[data-bot-title]")) && height >= 40; })()`,
		);
		assert.ok(tall, "the title is as tall as a finger");
		await b.click("button[data-bot-title]");
		await up();
		await shot("phone-2-apps");
		await b.click(`[data-bot-app="${widget}"]`);
		await b.wait(has("[data-bot-app-title]"));
		await b.wait(says("[data-bot-app-title]", "Consume list"));
		await b.wait(`document.querySelector("[data-bot-sheet]") === null`);
		await shot("phone-3-consume", 6_000);
		await b.click("[data-bot-opens]");
		await up();
		await shot("phone-4-switch");
		await b.click(`[data-bot-app]:not([data-bot-app="${widget}"])`);
		await b.wait(says("[data-bot-app-title]", "To-do"));
		await shot("phone-5-todo", 1_500);
		await b.click("[data-bot-opens]");
		await up();
		await b.click("[data-bot-chat]");
		await b.wait(has("button[data-bot-title]"));
		await page.open(`/at/w/${other}`);
		await b.wait(has("[data-bot-bar]"));
		await shot("phone-6-other-chat");
		await b.click("[data-coding-rail-open]");
		await b.wait(has("[data-bot-apps]"));
		await shot("phone-7-sidebar");
		await b.colorScheme("dark");
		await shot("phone-7-sidebar-dark");
		await page.open(`/at/w/${main}`);
		await b.click("button[data-bot-title]");
		await up();
		await shot("phone-2-apps-dark");
		assert.deepEqual(b.errors, []);
	});

	it("still opens the list from the card its chat had before the move", BROWSER, async () => {
		const b = page.browser;
		await b.size(DESKTOP);
		await page.open(`/at/w/${main}`);
		await b.wait(says("body", "Here is your list."));
		// The card names the widget where it was; it is found where it went.
		await b.click(`[data-things-shown="${widget}"] [data-things-shown-open]`);
		await b.wait(has("[data-html-widgets-view]"));
	});

	it("lists them under the bot in the sidebar on a desktop", BROWSER, async () => {
		const b = page.browser;
		await b.size(DESKTOP);
		await b.colorScheme("light");
		await page.open(`/at/w/${main}`);
		await b.wait(has("[data-bot-apps]"));
		await shot("desktop-1-chat");
		await b.click("[data-bot-apps] a");
		await b.wait(has("[data-bot-apps] a[aria-current]"));
		await shot("desktop-2-consume", 5_000);
		await b.colorScheme("dark");
		await shot("desktop-2-consume-dark");
		await b.colorScheme("light");
		await b.click("[data-coding-rail-collapse]");
		await b.click("[data-bot-opens]");
		await up();
		await shot("desktop-3-sidebar-collapsed");
		assert.deepEqual(b.errors, []);
	});

	it(
		"leaves Pi's sidebar tree alone when there are no bots, and groups Bots, Projects and Chats once there is one",
		BROWSER,
		async () => {
			const b = page.browser;
			const by = { kind: "person", person: page.as.person } as const;
			const pi = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
			const garden = await server(
				async (ctx) =>
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							Project as never,
							{ workspace: pi, name: "Garden", input: { folder: ids.folder(folder) } as never, by },
							ctx,
						)
					).workspace,
			);
			const placesRow = (id: WorkspaceId) => `[data-coding-section="pi.coding.places"] [data-coding-item="${id}"]`;

			await b.size(DESKTOP);
			await page.open(`/at/w/${main}`);
			// Expand the rail after the collapsed-sidebar test above.
			await b.wait(has("[data-coding-rail-collapse]"));
			if (
				await b.evaluate<boolean>(
					`document.querySelector("[data-coding-rail-collapse]")?.getAttribute("aria-expanded") === "false"`,
				)
			) {
				await b.click("[data-coding-rail-collapse]");
			}

			// With one bot: Bots, Projects (Garden), and Chats render, and Pi's own tree hides root places.
			await b.wait(has("[data-bots]"));
			await b.wait(has(`[data-bots-projects] [data-coding-item="${garden}"]`));
			await b.wait(has("[data-bots-chats]"));
			assert.equal(await b.evaluate<boolean>(has(placesRow(garden))), false);

			// With zero bots: none of the plugin's sections render, and Pi's own tree shows all root places.
			await asOwner(async (ctx) => {
				await (await ctx.get(MyMarks, {})).set({ workspace: bot, row: bot, mark: BotMark.name, value: false }, ctx);
			});
			await b.wait(`document.querySelector("[data-bots]") === null`);
			await b.wait(`document.querySelector("[data-bots-projects]") === null`);
			await b.wait(`document.querySelector("[data-bots-chats]") === null`);
			await b.wait(has(placesRow(garden)));
			await b.wait(has(placesRow(bot)));

			// Restore the bot mark and confirm Bots / Projects / Chats grouping returns.
			await asOwner(async (ctx) => {
				await (await ctx.get(MyMarks, {})).set({ workspace: bot, row: bot, mark: BotMark.name, value: true }, ctx);
			});
			await b.wait(has("[data-bots]"));
			await b.wait(has(`[data-bots-projects] [data-coding-item="${garden}"]`));
			await b.wait(has("[data-bots-chats]"));
			assert.equal(await b.evaluate<boolean>(has(placesRow(garden))), false);
			assert.deepEqual(b.errors, []);
		},
	);
});
