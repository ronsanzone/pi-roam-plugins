// The coordinator's page in a real browser, on a real server with scripted models: a project with its goal line, a goal
// that waits for the person, one a worker is at, a worker that asks the person itself, a worker that failed, a goal that
// is done, an archived worker and two suggestions. It checks what a person must see and be able to do there, and that the page logs no error. Runs only
// with `CHROMIUM_BIN` (a Chromium or Chrome; the driver starts its own headless one on a profile of its own). With
// `PROJECTS_SHOTS` naming a folder it leaves screenshots there: desktop and phone width, light and dark.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type SessionId,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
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
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type Plan as Board, type CoordinatorId, CoordinatorKind } from "../contract.ts";
import { Coordinators } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.PROJECTS_SHOTS;
const BROWSER = { timeout: 90_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };
const T = "ronsanzone__projects__coordinator__";

process.env.LOCAL_PROJECTS_TICK_MS = "100";
process.env.LOCAL_PROJECTS_GATHER_MS = "300";
process.env.LOCAL_PROJECTS_GAP_MS = "300";

let folder: string;
let page: OpenedPage;
let home: WorkspaceId;
let thing: CoordinatorId;
let lead: SessionId;

type Scope = Parameters<Parameters<OpenedPage["server"]["host"]["root"]>[0]>[0];
const server = <R>(fn: (ctx: Scope) => Promise<R>) => page.server.host.root(fn, context);
const asOwner = async <R>(fn: (ctx: Scope) => Promise<R>): Promise<R> =>
	(await page.server.client(page.as, context)).root(fn as never, context) as Promise<R>;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A model that says `script`, an answer a request. */
async function model(...script: string[]): Promise<ModelChoice> {
	const provider = await testModelProvider(page.server, { workspace: home, by: page.as, script }, context);
	return { provider, model: ids.model("faux-1"), thinking: "off" };
}
const calls = (...tools: readonly (readonly [string, JsonValue])[]) =>
	callAnswer("codemode", {
		code: `const out = []; for (const [tool, args] of ${JSON.stringify(tools)}) out.push(await tools["${T}" + tool](args)); return JSON.stringify(out);`,
	});
/** A model's turn that says what it is at, and ends only once `file` is there. */
const notesAndWaits = (note: string, file: string) =>
	callAnswer("codemode", {
		code: `await tools.${T}note({ text: ${JSON.stringify(note)} }); return await tools.bash({ command: "while [ ! -e ${folder}/${file} ]; do sleep 0.1; done" })`,
	});
const waits = (file: string) =>
	callAnswer("codemode", {
		code: `return await tools.bash({ command: "while [ ! -e ${folder}/${file} ]; do sleep 0.1; done" })`,
	});
const go = (file: string) => writeFile(join(folder, file), "");

const conversation = (session: SessionId, ctx: Scope) =>
	ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
const say = (session: SessionId, text: string) =>
	asOwner(async (ctx) => {
		await withTicks(await conversation(session, ctx), "send")!.submit(
			{ parts: [text], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		);
	});
const heard = (session: SessionId, text: string) =>
	asOwner(async (ctx) => {
		const feed = withTicks(await conversation(session, ctx), "read")!;
		await until(feed.view, (view) => JSON.stringify(view).includes(text), within(`"${text}"`, ctx));
	});
const board = (): Promise<Board> =>
	server(async (ctx) => (await (await ctx.get(Coordinators, {})).read({ thing }, ctx))!.board);
async function boardWhen(is: (board: Board) => boolean): Promise<Board> {
	for (let n = 0; n < 400; n++) {
		const now = await board();
		if (is(now)) return now;
		await pause(50);
	}
	throw new Error(`the board never came to it: ${JSON.stringify(await board())}`);
}
const sessionOfWorker = async (name: string) => (await board()).workers.find((each) => each.name === name)!.session;

/** The plugin's files where a test server loads them: not the checkout, whose node_modules hold plugins of their own. */
async function pluginCopy(): Promise<string> {
	const copy = join(folder, "plugin");
	await mkdir(copy);
	for (const name of await readdir(ROOT)) {
		if (/\.(tsx?|json|css|svg|md)$/.test(name)) await cp(join(ROOT, name), join(copy, name));
	}
	return copy;
}

/**
 * A project whose coordinator has a goal line, a goal waiting for the person's answer, a goal with a worker at it, a
 * worker that failed, a finished goal, an archived worker and two suggestions.
 */
async function world(): Promise<void> {
	home = await server(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: page.as.person } as const;
		const input = { folder: ids.folder(folder) };
		return (
			await makeWorkspace(
				things,
				Project,
				{ workspace: await things.pi({}, ctx), name: "Pi themes", input, by },
				ctx,
			)
		).workspace;
	});
	const start = (name: string, brief: string, choice: ModelChoice, goal?: string) =>
		["start", { name, brief, model: choice, ...(goal === undefined ? {} : { goal }) }] as const;
	const choice = await model(
		calls(
			[
				"goal",
				{
					id: "themes",
					title: "Pi has themes you can switch",
					done: "A person switches between at least three themes in Settings, and each passes the contrast check",
					next: "When the palettes are mapped, split picker and contrast check",
				},
			],
			["goal", { id: "icons", title: "Icons follow the theme", done: "Every icon reads in light and dark" }],
			[
				"goal",
				{
					id: "font",
					title: "One interface font",
					done: "The font is chosen and set everywhere",
					state: "waiting",
					ask: "Inter or IBM Plex Sans for the interface? I recommend Inter: it is already bundled.",
					choices: ["Inter (recommended)", "IBM Plex Sans"],
				},
			],
			start(
				"Map the palettes",
				"Map the 41 palettes to tokens.",
				await model(notesAndWaits("Mapping palette 17 of 41 to tokens", "never"), "Mapped."),
				"themes",
			),
			start(
				"Audit the icons",
				"Check every icon in both schemes.",
				await model(waits("icons"), "All 87 icons read in light and dark; 4 needed a currentColor fill, changed."),
				"icons",
			),
			start(
				"List the old shortcuts",
				"List them.",
				await model(waits("shortcuts"), "Listed the 12 shortcuts in docs/shortcuts.md."),
			),
			start(
				"Pick the accent colour",
				"Pick it.",
				await model(
					waits("accent"),
					callAnswer("codemode", {
						code: `return JSON.stringify(await tools.pi__things__workspace__ask({ question: "Teal or amber as the accent colour?", choices: ["Teal", "Amber"], why: "Both pass the contrast check on every palette." }));`,
					}),
					"I asked you which accent colour to use, teal or amber, and go on once you answered.",
					"Teal is the accent colour now, set in the tokens.",
				),
				"themes",
			),
			start(
				"Check the contrast",
				"Run the contrast check.",
				await model(`${callAnswer("codemode", {}).replace(/ .*$/s, "")} nonsense`),
			),
			[
				"offer",
				{
					offers: [
						{ title: "A density setting", why: "Asked for twice in the issues; small once tokens exist" },
						{ title: "Session shortcuts", why: "The old list shows three that collide" },
					],
				},
			],
		),
		"Five workers are on it: the palettes, the accent colour, the icons, the old shortcuts and the contrast check. One question for you, in the card above.",
		"The contrast check failed before it ran anything. I will start it again once the palettes are mapped.",
		calls(["goal", { id: "icons", state: "done", result: "All 87 icons read in light and dark; 4 were changed" }]),
		"The icons are done: all 87 read in both schemes, 4 were changed.",
		"The old shortcuts are listed in docs/shortcuts.md.",
		"The accent colour worker waits for your answer: teal or amber, beside this chat.",
		"Teal is the accent colour.",
		"Inter it is. I will have it set everywhere once the themes are in.",
		"Starting the density setting.",
	);
	thing = await server(async (ctx) => {
		const by = { kind: "person", person: page.as.person } as const;
		const made = await makeThing(
			await ctx.get(Things, {}),
			CoordinatorKind,
			{ workspace: home, name: "Coordinator", input: { model: choice, limit: 6 }, by },
			ctx,
		);
		return made.thing;
	});
	lead = (await boardWhen(({ coordinator }) => coordinator !== null)).coordinator!;
	await asOwner(async (ctx) => {
		const held = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: home, thing }), "edit")!;
		await held.setAim({ aim: AIM }, ctx);
	});
	await say(lead, "Themes for Pi: palettes, icons that follow, one font. And list the old shortcuts.");
	await heard(lead, "The contrast check failed before it ran anything.");
	await go("icons");
	await heard(lead, "The icons are done");
	await go("shortcuts");
	await heard(lead, "The old shortcuts are listed");
	const shelved = await sessionOfWorker("List the old shortcuts");
	await asOwner(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace: home }), "move")!.archiveWorkspace(
			{ workspace: shelved as string as WorkspaceId, archived: true },
			ctx,
		);
	});
	// Heard and at rest: it goes without a word to the coordinator.
	await boardWhen(({ workers }) => workers.find(({ name }) => name === "List the old shortcuts")?.away === "archived");
	await go("accent");
	await heard(lead, "The accent colour worker waits for your answer");
	await boardWhen(({ workers }) => workers.find(({ name }) => name === "Map the palettes")?.note !== "");
}

const AIM = "Themes for Pi that people can switch, readable in light and dark";
const OVERVIEW = "[data-projects-overview]";
const NEEDS = `${OVERVIEW} section[aria-label="Needs you"]`;
/** The coordinator's own question, with its goal; and a worker's, with the worker. */
const OWN = `${NEEDS} [data-goal="waiting"]`;
const ASKING = `${NEEDS} [data-asking]`;

const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;
/** Whether what `selector` matches says `text`. */
const says = (selector: string, text: string) =>
	`(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "").includes(${JSON.stringify(text)})`;

/**
 * Waits until what `selector` matches has finished appearing: fully opaque, and nothing in it still moves into place.
 * A mark that turns for as long as a worker works never ends, and is let turn (the driver's `settled` waits for it);
 * an animation that ended and keeps its last frame is at rest.
 */
const rested = (selector: string) =>
	page.browser.wait(
		`(() => { const e = document.querySelector(${JSON.stringify(selector)}); return e !== null && getComputedStyle(e).opacity === "1"` +
			' && e.getAnimations({ subtree: true }).every((each) => each.playState !== "running" || each.effect?.getComputedTiming().iterations === Infinity); })()',
	);

/** Saves the page as `<name>.png` in `PROJECTS_SHOTS`, where that is given. */
async function shot(name: string): Promise<void> {
	if (SHOTS === undefined) return;
	// Words still fading in are no picture of the page.
	await rested("body");
	await page.browser.screenshot(join(SHOTS, `${name}.png`));
}

/** The coordinator's session on a page of `viewport` in `scheme`, once its chat and its status line are drawn. */
async function at(viewport: Viewport, scheme: "light" | "dark"): Promise<void> {
	const b = page.browser;
	await b.size(viewport);
	await b.colorScheme(scheme);
	await page.open(`/at/w/${lead}`);
	await b.wait(shown("[data-projects-status]"));
	await b.wait(says("body", "The accent colour worker waits for your answer"));
}

describe("the coordinator's page in a browser", () => {
	before(async () => {
		if (BROWSER.skip !== false) return;
		folder = await realpath(await mkdtemp(join(tmpdir(), "projects-shots-")));
		page = await openPage(
			{ plugins: [await pluginCopy(), TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP },
			context,
		);
		await world();
	});
	after(async () => {
		if (BROWSER.skip !== false) return;
		await go("never");
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it(
		"shows at desktop width what needs the person, what moves, what is suggested and what is done",
		BROWSER,
		async () => {
			const b = page.browser;
			await at(DESKTOP, "light");
			// Beside the chat by itself the first time.
			await b.wait(shown("[data-projects-overview]"));
			await b.wait(says(OVERVIEW, "Mapping palette 17 of 41 to tokens"));
			const status = await b.text("[data-projects-status]");
			for (const fact of ["2 need you", "1 failed", "1 working"])
				assert.ok(status.includes(fact), `${fact}: ${status}`);
			assert.ok(await b.evaluate(says(OVERVIEW, AIM)), "the project's goal line");
			const sections = await b.evaluate<Record<string, string>>(
				`Object.fromEntries([...document.querySelectorAll("${OVERVIEW} section")].map((section) => [section.getAttribute("aria-label"), section.innerText]))`,
			);
			assert.deepEqual(Object.keys(sections), ["Needs you", "In progress", "Suggested", "Done"]);
			for (const [section, words] of [
				["Needs you", "One interface font"],
				["Needs you", "Inter or IBM Plex Sans for the interface?"],
				["Needs you", "Pick the accent colour"],
				["Needs you", "Goal: Pi has themes you can switch"],
				["Needs you", "Teal or amber as the accent colour?"],
				["Needs you", "Check the contrast"],
				["In progress", "Pi has themes you can switch"],
				["In progress", "Next: When the palettes are mapped"],
				["In progress", "Map the palettes"],
				["Suggested", "A density setting"],
				["Suggested", "Session shortcuts"],
				["Done", "Icons follow the theme"],
				["Done", "All 87 icons read in light and dark; 4 were changed"],
				["Done", "List the old shortcuts"],
				["Done", "Archived"],
			] as const)
				assert.ok(sections[section]?.includes(words), `${section}: ${words}\n${sections[section]}`);
			for (const question of [OWN, ASKING])
				assert.equal(
					await b.evaluate(`document.querySelectorAll('${question} [role="radio"]').length`),
					2,
					question,
				);
			// At rest since it asked, and no finished worker for that.
			assert.equal(
				await b.evaluate(
					`document.querySelector('${ASKING} button[aria-label="Pick the accent colour, asks you"]') !== null`,
				),
				true,
				"the asking worker's name",
			);
			// Its session can't be read: nothing to press.
			assert.equal(
				await b.evaluate(`document.querySelector('${OVERVIEW} [data-worker="archived"] button') === null`),
				true,
				"an archived worker is no button",
			);
			await rested(OVERVIEW);
			await shot("desktop-light");
			await at(DESKTOP, "dark");
			await b.wait(says(OVERVIEW, "Mapping palette 17 of 41 to tokens"));
			await rested(OVERVIEW);
			await shot("desktop-dark");
			assert.deepEqual(b.errors, []);
		},
	);

	it("is the chat with its status line on a phone, the Overview a press away", BROWSER, async () => {
		const b = page.browser;
		for (const scheme of ["light", "dark"] as const) {
			await at(PHONE, scheme);
			assert.equal(await b.evaluate(shown(OVERVIEW)), false, "the chat alone at first");
			// The first of its facts, where there is no room for all.
			assert.equal((await b.text("[data-projects-status]")).trim(), "2 need you");
			await rested("[data-projects-status]");
			await shot(`phone-${scheme}-chat`);
			await b.click("[data-projects-status]");
			await b.wait(shown(`${OWN} [role="radio"]`));
			await b.wait(shown(`${ASKING} [role="radio"]`));
			await b.wait(says(OVERVIEW, "Mapping palette 17 of 41 to tokens"));
			await rested(OVERVIEW);
			await shot(`phone-${scheme}-overview`);
			// The rest of it, a scroll down.
			await b.evaluate(
				`document.querySelector('${OVERVIEW} [data-worker="archived"]').scrollIntoView({ block: "end" })`,
			);
			assert.ok(await b.evaluate(says(`${OVERVIEW} [data-worker="archived"]`, "Archived")));
			await shot(`phone-${scheme}-overview-end`);
		}
		assert.deepEqual(b.errors, []);
	});

	it(
		"lets a person open a worker beside the chat, answer a worker's and the coordinator's question in the Overview and start a suggestion",
		BROWSER,
		async () => {
			const b = page.browser;
			await at(DESKTOP, "light");
			await b.wait(shown(OVERVIEW));
			// Both questions' forms are drawn: nothing above the row to press moves any more.
			for (const question of [OWN, ASKING]) await b.wait(shown(`${question} [role="radio"]`));
			await rested(OVERVIEW);
			const worker = await sessionOfWorker("Map the palettes");
			await b.click(`${OVERVIEW} button[aria-label^="Map the palettes"]`);
			await b.wait(shown(`[data-projects-worker="${worker}"]`));
			await b.wait(says(`[data-projects-worker="${worker}"]`, "Map the 41 palettes to tokens."));
			await rested(`[data-projects-worker="${worker}"]`);
			await shot("desktop-light-worker");

			await b.click("[data-projects-status]");
			// The worker's own question, answered where the person looks: the worker goes on, and no longer needs them.
			await b.click(`${ASKING} [role="radio"]`);
			await b.click(`${ASKING} button[type="submit"]`);
			await heard(lead, "Teal is the accent colour.");
			await b.wait(`document.querySelector('${ASKING}') === null`);
			await b.wait(says("[data-projects-status]", "1 needs you"));
			await rested(OVERVIEW);
			await shot("desktop-light-answered");

			await b.click(`${OWN} [role="radio"]`);
			await b.click(`${OWN} button[type="submit"]`);
			await heard(lead, "Inter it is.");
			assert.equal(
				(await boardWhen(({ goals }) => goals.find(({ id }) => id === "font")?.state === "active")).batch,
				null,
			);
			await b.wait(`!${says("[data-projects-status]", "needs you")}`);
			await b.wait(`document.querySelector('${OVERVIEW} [role="radio"]') === null`);

			await b.click(`${OVERVIEW} button[aria-label="Start: A density setting"]`);
			await heard(lead, "Starting the density setting.");
			assert.deepEqual(
				(await board()).offers.map(({ state }) => state),
				["started", "offered"],
			);
			await b.wait(`document.querySelectorAll('${OVERVIEW} [data-state="offered"]').length === 1`);
			await b.wait(says("body", "Starting the density setting."));
			await rested(OVERVIEW);
			// An answer's words are drawn one after another, by no animation the page could be asked about: a picture's
			// wait, not the test's.
			if (SHOTS !== undefined) await pause(1_500);
			await shot("desktop-light-after");
			assert.deepEqual(b.errors, []);
		},
	);
});
