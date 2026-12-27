// The studio in a real browser on a real server, beside a chat a person reads: comparing drafts, frames that show and
// scroll where the person is, at true size in the whole window, undo, and asking the session's agent. A full page,
// because a frame is a copy of one.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { withColor } from "../colors.ts";
import { type DraftId, DraftKind } from "../contract.ts";
import { themeOf } from "../themes/catalogue.ts";
import type { ThemeData } from "../themes/theme.ts";

// A copy without `node_modules`: Pi Roam's own plugins lie in there, and no plugin may lie inside another.
const ROOT = join(mkdtempSync(join(tmpdir(), "studio-")), "themes");
cpSync(fileURLToPath(new URL("../", import.meta.url)), ROOT, {
	recursive: true,
	filter: (path) => !["node_modules", "test"].includes(basename(path)),
});
after(() => rmSync(join(ROOT, ".."), { recursive: true }));

const LONG = Array.from(
	{ length: 40 },
	(_, at) => `Paragraph ${at}: some words to read, [a link](https://example.com).`,
);
const DRAFTS = "ronsanzone__themes__draft__";
const ANSWERS = callAnswer("codemode", {
	code: `const [{ thing: draft }] = (await tools.pi__things__workspace__things({ kind: "ronsanzone__themes__draft" })).filter((row) => row.name === "One");
		const { draft: now } = await tools.${DRAFTS}read({ draft });
		await tools.${DRAFTS}set_color({ draft, side: "dark", color: "accent", value: "#6fb7c9" });
		await tools.${DRAFTS}answer({ draft, comment: now.comments[0].id, text: "Teal now." });`,
});

let page: OpenedPage;
let session: WorkspaceId;
let one: DraftId;
let two: DraftId;
let draft: (name: string, input: { light?: ThemeData; dark?: ThemeData }) => Promise<DraftId>;

const dark = (value: string): ThemeData => withColor(themeOf("waffle-cat"), "background", value);
const evaluate = <T>(expression: string) => page.browser.evaluate<T>(expression);
/** The frames' own documents, in the pane or, open, in the whole window. */
const FRAMES = `[...(document.querySelector("[data-themes-whole]") ?? document.querySelector("[data-themes-studio]")).querySelectorAll("iframe")]`;
const inFrames = <T>(each: string) =>
	evaluate<T[]>(`${FRAMES}.map((frame) => { const page = frame.contentDocument; return ${each}; })`);
const grounds = () =>
	inFrames<string>(`page.documentElement.style.getPropertyValue("--semantic-color-background-canvas")`);
const ready = () =>
	page.browser.wait(`${FRAMES}.length === 2 && ${FRAMES}.every((frame) => frame.dataset.ready === "")`);
/** The paragraph at the top edge of what scrolls in `root`'s chat. */
const TOP = `((root) => { const chat = root.querySelector("[data-transcript-scroller]"); const { top } = chat.getBoundingClientRect();
	return [...chat.querySelectorAll("p")].find((p) => p.getBoundingClientRect().bottom > top + 1)?.textContent.slice(0, 13); })`;
const press = async (find: string) => {
	await page.browser.wait(`(${find}) != null`);
	await evaluate(
		`(() => { for (const old of document.querySelectorAll("[data-pressed-here]")) old.removeAttribute("data-pressed-here"); (${find}).setAttribute("data-pressed-here", ""); })()`,
	);
	await page.browser.click("[data-pressed-here]");
};
const button = (name: string, root = "document") =>
	`[...${root}.querySelectorAll("button")].find((each) => (each.innerText.trim() || each.getAttribute("aria-label")) === ${JSON.stringify(name)} && each.checkVisibility())`;
const option = (name: string) =>
	`[...document.querySelectorAll('[role="option"], [role="menuitem"]')].find((each) => each.innerText.trim() === ${JSON.stringify(name)} && each.checkVisibility())`;

beforeEach(async () => {
	page = await openPage(
		{
			plugins: [ROOT, TEST_MODEL_PROVIDER],
			as: owner,
			viewport: { width: 1500, height: 950, phone: false },
			colorScheme: "dark",
		},
		context,
	);
	const by = { kind: "person", person: page.as.person } as const;
	const root = <T>(fn: Parameters<typeof page.server.host.root<T>>[0]) => page.server.host.root<T>(fn, context);
	const pi = await root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(
		page.server,
		{ workspace: pi, by: page.as, script: [LONG.join("\n\n"), ANSWERS, "Changed and answered."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	await root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: "Themes", input: { model }, by },
			ctx,
		);
		session = made.workspace;
	});
	draft = (name, input) =>
		root(async (ctx) => {
			const things = await ctx.get(Things, {});
			return (await makeThing(things, DraftKind, { workspace: session, name, input, by }, ctx)).thing;
		});
	one = await draft("One", { dark: dark("#101820"), light: themeOf("orchard-breeze") });
	two = await draft("Two", { dark: dark("#201018"), light: themeOf("glacier-mint") });
	await page.open(`/at/w/${session}?app=pi.coding.app`);
	await page.browser.wait(`document.querySelector("[data-composer-field]") !== null`);
	await page.browser.type("[data-composer-field] [contenteditable], [data-composer-field] textarea", "Tell me more.");
	await press(button("Send"));
	await page.browser.wait(`document.querySelector("[data-transcript-answer-foot]") !== null`);
});
afterEach(async () => {
	const errors = [page.browser.errors, page.server.errors];
	await page.close(context);
	assert.deepEqual(errors, [[], []]);
});

/** Opens a draft beside the chat, from the session's own +. */
async function open(name: string): Promise<void> {
	await press(`document.querySelector("[data-coding-add]")`);
	await press(option(name));
	await ready();
}

/** Opens the colours, comments and changes. */
const editing = () => press(`document.querySelector("[data-themes-edit]")`);

/** Changes a draft on the server, as an agent or another person would. */
const change = (thing: DraftId, value: string) =>
	page.server.host.root(async (ctx) => {
		const client = await page.server.client(page.as, context);
		await client.root(async (mine) => {
			const draft = await mine.get(DraftKind.contract, { workspace: session, thing });
			await draft.setColor!({ side: "dark", color: "background", value }, mine);
		}, ctx);
	}, context);

it("opens for choosing, compares with another draft, live, and keeps what a person looks at over a tab and a reload", async () => {
	await open("One");
	assert.ok(
		await evaluate(`document.querySelector("[data-themes-hex], [data-themes-say], [data-themes-change]") === null`),
	);
	await press(`document.querySelector("[data-themes-pick]")`);
	await page.browser.wait(`document.querySelector('[role="option"]') !== null`);
	const groups = await evaluate(
		`[...document.querySelectorAll('[role="group"]')].filter((each) => each.querySelector('[role="option"]')).map((each) => each.innerText.split("\\n").slice(0, 3).map((line) => line.trim()))`,
	);
	assert.deepEqual(groups, [
		["Drafts", "Two", "One, light"],
		["Dark themes", "Merino Dark", "Waffle Cat"],
		["Light themes", "Glacier Mint", themeOf("waffle-cat-fall-light").name],
	]);
	await press(option("Two"));
	await ready();
	assert.deepEqual(await grounds(), ["#101820", "#201018"]);
	assert.match(await evaluate(`document.querySelector("[data-themes-pick]").innerText`), /Compare with\s*Two/);
	await change(two, "#331122");
	await page.browser.wait(
		`${FRAMES}[1].contentDocument.documentElement.style.getPropertyValue("--semantic-color-background-canvas") === "#331122"`,
	);
	// The other side of both, and back.
	await press(button("Light"));
	const [mine, theirs] = [themeOf("orchard-breeze").background, themeOf("glacier-mint").background];
	assert.deepEqual(await grounds(), [mine, theirs]);
	await press(button("Dark"));
	await editing();
	await press(button("Samples"));
	await page.browser.wait(
		`${FRAMES}.every((frame) => frame.contentDocument.querySelector("[data-transcript-scroller]") === null)`,
	);
	// Another tab in the studio's place, and back.
	await open("Two");
	await press(`[...document.querySelectorAll('[role="tab"]')].find((each) => each.innerText.trim() === "One")`);
	await ready();
	for (const _ of [0, 1]) {
		assert.deepEqual(await grounds(), ["#101820", "#331122"]);
		assert.equal(await evaluate(`${button("Samples")}.getAttribute("aria-pressed")`), "true");
		await page.browser.reload();
		await ready();
	}
});

it("shows the place the person reads, scrolls the frames together, and is never smaller with more room", async () => {
	await open("One");
	// Pi puts a chat back to its start as a pane opens beside it, so the person scrolls to where they were.
	const read = (top: number) => evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = ${top}`);
	const stand = (at: string) =>
		page.browser.wait(`${FRAMES}.every((frame) => ${TOP}(frame.contentDocument) === ${JSON.stringify(at)})`);
	await read(900);
	const early = await evaluate<string>(`${TOP}(document)`);
	assert.match(early, /^Paragraph [12]\d/);
	await stand(early);
	await read(700);
	const at = await evaluate<string>(`${TOP}(document)`);
	assert.notEqual(at, early);
	await stand(at);
	// A copy taken anew stands there too.
	await editing();
	await press(`document.querySelector("[data-themes-copy]")`);
	await ready();
	await stand(at);
	// One frame scrolled, both move, and the page itself doesn't.
	await evaluate(`${FRAMES}[0].contentDocument.querySelector("[data-transcript-scroller]").scrollTop -= 500`);
	await page.browser.wait(
		`(() => { const [a, b] = ${FRAMES}.map((frame) => ${TOP}(frame.contentDocument)); return a === b && a !== ${JSON.stringify(at)}; })()`,
	);
	assert.equal(await evaluate(`${TOP}(document)`), at);
	await press(button("Done"));
	const scales: number[] = [];
	for (const width of [1100, 1500, 1800, 2200, 2600, 3400, 4200]) {
		await page.browser.size({ width, height: 1000, phone: false });
		await page.browser.wait(`innerWidth === ${width}`);
		await evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
		scales.push(
			...(await evaluate<number[]>(
				`${FRAMES}.slice(0, 1).map((frame) => frame.getBoundingClientRect().width / frame.offsetWidth)`,
			)),
		);
	}
	assert.deepEqual(
		scales,
		scales.toSorted((a, b) => a - b),
		"no smaller with more room",
	);
	assert.ok(scales[0]! > 0.4 && scales.at(-1)! > 0.99, String(scales));
	await page.browser.size({ width: 1500, height: 950, phone: false });
	const moved = await inFrames<string>(`${TOP}(page)`);
	await press(`document.querySelector("[data-themes-full]")`);
	await page.browser.wait(`document.querySelector("[data-themes-whole]") !== null`);
	await ready();
	assert.deepEqual(await inFrames(`frame.getBoundingClientRect().width / frame.offsetWidth`), [1, 1], "true size");
	assert.ok(Math.min(...(await inFrames<number>(`frame.getBoundingClientRect().height`))) > 750);
	assert.deepEqual(await inFrames(`${TOP}(page)`), moved);
	await page.browser.escape();
	await page.browser.wait(`document.querySelector("[data-themes-whole]") === null`);
});

it("undoes a side written over, and takes a short color code or says why not", async () => {
	await open("One");
	await editing();
	await change(one, "#203040");
	await page.browser.wait(
		`/changed Dark, Page/.test(document.querySelector('[data-themes-change="color"]')?.innerText)`,
	);
	await press(button("Undo"));
	await page.browser.wait(
		`${FRAMES}[0].contentDocument.documentElement.style.getPropertyValue("--semantic-color-background-canvas") === "#101820"`,
	);
	await evaluate(`document.querySelector("[data-themes-hex]").select()`);
	const retype = async (text: string) => {
		await page.browser.click("[data-themes-hex]");
		await evaluate(`document.querySelector("[data-themes-hex]").select()`);
		await page.browser.call("Input.insertText", { text });
		await evaluate(`document.querySelector("[data-themes-say]").focus()`);
	};
	await retype("#0af");
	await page.browser.wait(`document.querySelector("[data-themes-hex]").value === "#00aaff"`);
	await press(button("Show 2 earlier"));
	const undos = await evaluate<string[]>(
		`[...document.querySelectorAll("[data-themes-change] button")].map((each) => each.innerText.trim())`,
	);
	assert.deepEqual(undos, ["Undo", "Undo with 1 newer", "Undo with 2 newer"], "says what goes with it");
	await retype("#12");
	await page.browser.wait(`/A color code is/.test(document.querySelector("[data-themes-detail]").innerText)`);
	assert.equal(await evaluate(`document.querySelector("[data-themes-hex]").value`), "#12");
});

it("asks the session's agent about the open comments, once, and shows its answer", async () => {
	await open("One");
	await editing();
	await page.browser.type("[data-themes-say]", "Cooler links.");
	await press(button("Comment"));
	await press(button("Ask the agent"));
	await page.browser.wait(`document.querySelector("[data-themes-comment-id]").innerText.includes("Teal now.")`);
	const said = await evaluate<string>(
		`[...document.querySelectorAll("article[data-transcript-user]")].at(-1).innerText`,
	);
	assert.match(said, /act on my comments on the theme draft\s*@?\s*One/);
	assert.match(said, /- Dark, Links: Cooler links\./);
	assert.ok(await evaluate(`document.querySelector("[data-themes-ask]") === null`));
	assert.equal(await evaluate(`document.querySelector("[data-themes-hex]").value`), "#6fb7c9");
	// Asked about and not answered yet: still so after a reload. The comment is on the colour picked after "Whole draft".
	await page.browser.click("[data-themes-say]");
	await press(button("Whole draft"));
	await press(`document.querySelector('[data-themes-color="danger"]')`);
	await page.browser.type("[data-themes-say]", "Redder.");
	await press(button("Comment"));
	await page.browser.wait(`/Dark, Failure text/.test(document.querySelector("[data-themes-comment-id]").innerText)`);
	await press(button("Ask the agent"));
	for (const _ of [0, 1]) {
		await page.browser.wait(`${button("Ask again")} !== undefined`);
		assert.ok(await evaluate(`${button("Ask the agent")} === undefined`));
		await page.browser.reload();
		await ready();
	}
	await press(button("Resolve"));
	await page.browser.wait(`document.querySelectorAll("[data-themes-comment-id]").length === 1`);
	// Resolved, it leaves, and the focus stays with the comments.
	await press(button("Resolve"));
	await page.browser.wait(`document.querySelector("[data-themes-comment-id]") === null`);
	assert.ok(await evaluate(`document.activeElement.matches("[data-themes-say]")`));
});

it("steps through the other drafts in the whole window, and takes a comment on one without closing it", async () => {
	await draft("Three", { dark: dark("#0a2a1a") });
	await open("One");
	await press(`document.querySelector("[data-themes-full]")`);
	await page.browser.wait(`document.querySelector("[data-themes-whole]") !== null`);
	await ready();
	const key = async (key: string, code: number) => {
		for (const type of ["keyDown", "keyUp"])
			await page.browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
	};
	const beside = (name: string) =>
		page.browser.wait(
			`document.querySelector("[data-themes-whole] [data-themes-pick]").innerText.endsWith(${JSON.stringify(name)})`,
		);
	await beside("Two");
	await key("ArrowRight", 39);
	await beside("Three");
	assert.deepEqual(await grounds(), ["#101820", "#0a2a1a"]);
	await press(`document.querySelector("[data-themes-whole] [data-themes-next]")`);
	await beside("Two");
	await key("ArrowLeft", 37);
	await beside("Three");
	await press(`[...document.querySelectorAll("[data-themes-whole] [data-themes-remark]")].at(-1)`);
	await page.browser.type("[data-themes-remark-box] textarea", "Softer.");
	await key("ArrowRight", 39);
	await beside("Three");
	await press(button("Comment", `document.querySelector("[data-themes-remark-box]")`));
	await page.browser.wait(`${button("1 comment")} !== undefined`);
	await page.browser.escape();
	await page.browser.wait(`document.querySelector("[data-themes-remark-box]") === null`);
	assert.ok(await evaluate(`document.querySelector("[data-themes-whole]") !== null`), "Escape closed the box alone");
	// It is on the draft it was written over.
	await page.browser.escape();
	await open("Three");
	await editing();
	await page.browser.wait(
		`/Whole draft[^]*Softer/.test(document.querySelector("[data-themes-comment-id]")?.innerText)`,
	);
});
