// Reminders as a person uses it, on a phone and a desktop, with made-up reminders: tick one off and take it back, add
// one. Full page: it is an app of a bot's project, so the title bar and the sidebar take part, and what it looks like at
// both widths is half the point. `APPLE_SHOTS` names a folder for screenshots.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, MyMarks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
} from "@earendil-works/pi-roam/v1/testing";
import { RemindersKind } from "../contract.ts";

const PLUGINS = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.APPLE_SHOTS;
const BROWSER = { timeout: 60_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };

let folder: string;
let page: OpenedPage;
let bot: WorkspaceId;
let thing: string;

/** The plugins as Pi reads them: without what only the repository has. */
async function copied(slug: string): Promise<string> {
	const to = join(folder, slug);
	await mkdir(to);
	for (const name of await readdir(join(PLUGINS, slug)))
		if (/\.(tsx?|json|css|svg|md|swift)$/.test(name)) await cp(join(PLUGINS, slug, name), join(to, name));
	return to;
}

const shot = async (name: string) => {
	if (SHOTS === undefined) return;
	const [width, height] = await page.browser.evaluate<[number, number]>("[innerWidth, innerHeight]");
	const metrics = { width, height, deviceScaleFactor: 2, mobile: width < 768 };
	await page.browser.call("Emulation.setDeviceMetricsOverride", metrics);
	await new Promise((resolve) => setTimeout(resolve, 900));
	// The owner is named after this Mac's account.
	await page.browser.evaluate(
		`(() => { const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (all.nextNode()) if (all.currentNode.data.toLowerCase() === ${JSON.stringify(userInfo().username)}) all.currentNode.data = "Ada"; })()`,
	);
	await page.browser.screenshot(join(SHOTS, `${name}.png`));
};
const row = (title: string) => `[data-reminder=${JSON.stringify(title)}]`;
const open = async (title: string) => page.browser.wait(`document.querySelector('${row(title)}') !== null`);

before(async () => {
	if (BROWSER.skip !== false) return;
	process.env.RONSANZONE_APPLE_HELPER = fileURLToPath(new URL("fixtures/made-up.mjs", import.meta.url));
	process.env.MADE_UP_ACCESS = "unasked";
	folder = await realpath(await mkdtemp(join(tmpdir(), "apple-page-")));
	if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
	const plugins = [await copied("apple"), await copied("bots")];
	page = await openPage({ plugins, as: machineOwner, viewport: PHONE }, context);
	const by = { kind: "person", person: page.as.person } as const;
	await page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input = { folder: ids.folder(folder) };
		const at = await things.pi({}, ctx);
		bot = (await makeWorkspace(things, Project, { workspace: at, name: "Mycroft", input, by }, ctx)).workspace;
		const made = { workspace: bot, name: "Reminders", input: {}, by };
		thing = (await makeThing(things, RemindersKind, made, ctx)).thing;
	}, context);
	await (await page.server.client(page.as, context)).root(async (ctx) => {
		const mark = { workspace: bot, row: bot, mark: "ronsanzone.bots.bot", value: true };
		await (await ctx.get(MyMarks, {})).set(mark as never, ctx);
	}, context);
});
after(async () => {
	delete process.env.RONSANZONE_APPLE_HELPER;
	delete process.env.MADE_UP_ACCESS;
	await page?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

it("asks the Mac, then ticks off, takes it back and adds one on a phone", BROWSER, async () => {
	const b = page.browser;
	await page.open(`/at/w/${bot}/t/${thing}`);
	await b.wait(`document.querySelector("[data-reminders-ask]") !== null`);
	await shot("phone-ask");
	await b.click("[data-reminders-ask]");
	await open("Water the plants");
	await shot("phone-light");
	const box = `${row("Buy light bulbs")} [role="checkbox"]`;
	const size = await b.evaluate<number>(`document.querySelector('${box}').closest("label").offsetHeight`);
	assert.ok(size >= 44, "as large as a thumb");
	await b.click(box);
	await b.wait(`document.querySelector('${row("Buy light bulbs")}').hasAttribute("data-done")`);
	await b.wait(`document.querySelector("[data-reminders-done]")?.innerText.includes("2")`);
	await b.click("[data-reminders-done]");
	await b.wait(`document.querySelector('${box}') !== null`);
	await b.click(box);
	await b.wait(`document.querySelector('[data-reminders-list="Home"] ${row("Buy light bulbs")}') !== null`);
	await b.type("[data-reminders-add] input", "Call the dentist");
	await shot("phone-add");
	await b.click('[data-reminders-add] button[type="submit"]');
	await b.wait(`document.querySelector('[data-reminders-list="Home"] ${row("Call the dentist")}') !== null`);
	await b.wait(`document.querySelector("[data-reminders-add] input").value === ""`);
	await b.colorScheme("dark");
	await shot("phone-dark");
	await b.size(DESKTOP);
	await b.wait(`document.querySelector("[data-bot-apps]") !== null`);
	await shot("wide-dark");
	await b.colorScheme("light");
	await shot("wide-light");
	assert.deepEqual(b.errors, []);
});
