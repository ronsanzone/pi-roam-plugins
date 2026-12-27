// A project's own icon in a real browser, on a real server: four projects in the sidebar. A person gives one an icon
// through its row's menu and the picker, with the keyboard alone and with presses, sees it in the row and takes it away
// again; at desktop and phone width, light and dark, alone, with Bots on and in two of the Themes plugin's themes. It
// checks that the page logs no error. Runs only with `CHROMIUM_BIN` (the driver starts its own headless one on a
// profile of its own). With `PROJECTS_SHOTS` naming a folder it leaves screenshots there, a contact sheet of every glyph
// in every colour among them.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { FolderIcon } from "@earendil-works/elanor-icons-react/folder";
import { FolderOpenIcon } from "@earendil-works/elanor-icons-react/folder-open";
import {
	BACKGROUND_CONTEXT as context,
	MyMarks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IconMark } from "../contract.ts";
import { COLORS, GLYPHS, writeIcon } from "../glyphs.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.PROJECTS_SHOTS;
const BROWSER = { timeout: 90_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };
type Scheme = "light" | "dark";
const SCHEMES = ["light", "dark"] as const;

let folder: string;
let page: OpenedPage;
/** The projects by name, as the rail lists them. */
let fieldNotes: WorkspaceId;
let garden: WorkspaceId;
let piThemes: WorkspaceId;
let rocketLab: WorkspaceId;

type Scope = Parameters<Parameters<OpenedPage["server"]["host"]["root"]>[0]>[0];
const server = <R>(fn: (ctx: Scope) => Promise<R>) => page.server.host.root(fn, context);
const asOwner = async <R>(fn: (ctx: Scope) => Promise<R>): Promise<R> =>
	(await page.server.client(page.as, context)).root(fn as never, context) as Promise<R>;

/** A plugin's files where a test server loads them: not the checkout, whose node_modules hold plugins of their own. */
async function pluginCopy(name: string): Promise<string> {
	const from = join(ROOT, "..", name);
	const copy = join(folder, name);
	await mkdir(copy);
	for (const entry of await readdir(from, { withFileTypes: true })) {
		const whole = entry.isDirectory() && !["node_modules", "test", "scripts", "docs"].includes(entry.name);
		if (whole || /\.(tsx?|json|css|svg|md)$/.test(entry.name))
			await cp(join(from, entry.name), join(copy, entry.name), { recursive: true });
	}
	return copy;
}

/** Four projects right below Pi. */
async function world(): Promise<void> {
	const made = (name: string) =>
		server(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const input = { folder: ids.folder(folder) };
			return (await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name, input, by }, ctx))
				.workspace;
		});
	fieldNotes = await made("Field notes");
	garden = await made("Garden");
	piThemes = await made("Pi themes");
	rocketLab = await made("Rocket lab");
}

/** The person's own mark on `project`, set as their page would. */
const mark = (project: WorkspaceId, name: string, value: string | boolean) =>
	asOwner(async (ctx) => {
		await (await ctx.get(MyMarks, {})).set({ workspace: project, row: project, mark: name, value }, ctx);
	});

const KEYS = {
	Tab: ["Tab", 9],
	Enter: ["Enter", 13, "\r"],
	ArrowDown: ["ArrowDown", 40],
	ArrowUp: ["ArrowUp", 38],
	ArrowRight: ["ArrowRight", 39],
	Home: ["Home", 36],
	End: ["End", 35],
	F10: ["F10", 121],
	" ": ["Space", 32, " "],
} as const satisfies Record<string, readonly [code: string, virtual: number, text?: string]>;
const SHIFT = 8;
const CTRL = 2;

/** Presses and releases `key`, as a keyboard would. */
async function press(key: keyof typeof KEYS, modifiers = 0): Promise<void> {
	const [code, windowsVirtualKeyCode, text] = KEYS[key];
	const event = { key, code, windowsVirtualKeyCode, modifiers };
	await page.browser.call("Input.dispatchKeyEvent", {
		...event,
		type: text === undefined ? "rawKeyDown" : "keyDown",
		...(text === undefined ? {} : { text }),
	});
	await page.browser.call("Input.dispatchKeyEvent", { ...event, type: "keyUp" });
	// A person's next key comes frames later. A sheet turns the focus back at its end on the next frame: a Tab sent
	// before that would leave the sheet for the page behind it.
	await page.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
}

/** Presses `key` until `reached` holds in the page, a few times at most. */
async function pressUntil(key: keyof typeof KEYS, reached: string, most: number): Promise<void> {
	for (let n = 0; n < most; n++) {
		if (await page.browser.evaluate<boolean>(`Boolean(${reached})`)) return;
		await press(key);
	}
	const at = await page.browser.evaluate<string>(
		'((e) => e === null ? "nothing" : e.tagName + " " + (e.getAttribute("aria-label") ?? e.textContent))(document.activeElement)',
	);
	assert.ok(
		await page.browser.evaluate<boolean>(`Boolean(${reached})`),
		`${key} never reached: ${reached}, but ${at}`,
	);
}

const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const shown = (selector: string) =>
	`${q(selector)}?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;
/** What has the keyboard's focus, by `attribute`. */
const focused = (attribute: string) =>
	page.browser.evaluate<string | null>(`document.activeElement?.getAttribute(${JSON.stringify(attribute)}) ?? null`);

const CHANGE = "ronsanzone.projects.change-icon";
const PICKER = "[data-projects-icon-picker]";
const CHOICE = "[data-projects-icon-choice]";
const row = (project: WorkspaceId) => `[data-coding-row="${project}"]`;
const fold = (project: WorkspaceId) => `[data-coding-fold="${project}"]`;
/** A row's ⋯, in the line its link stands in. */
const more = (project: WorkspaceId) => `div:has(> ${row(project)}) [data-coding-more]`;
const glyphIn = (within: string, glyph: string, color: string) =>
	`${within} [data-projects-glyph="${glyph}"][data-color="${color}"]`;

/** A path's outline in an icon's markup. */
const outline = (markup: string) => / d="([^"]+)"/.exec(markup)?.[1];
/** The rail's own folder, closed and open, as Pi draws them. */
const FOLDER = {
	closed: outline(renderToStaticMarkup(createElement(FolderIcon))),
	open: outline(renderToStaticMarkup(createElement(FolderOpenIcon))),
};

type Lead = { readonly kind: string; readonly outline: string | null; readonly box: readonly number[] };
/** What a project's row shows in its icon's place: each picture drawn there, with its box. */
const lead = (project: WorkspaceId) =>
	page.browser.evaluate<Lead[]>(
		`[...${q(fold(project))}.querySelectorAll("[data-projects-folder], [data-projects-glyph]")]` +
			".filter((each) => each.checkVisibility()).map((each) => { const box = each.getBoundingClientRect(); return {" +
			' kind: each.dataset.projectsFolder ?? "glyph", outline: each.querySelector("path")?.getAttribute("d") ?? null,' +
			" box: [box.x, box.y, box.width, box.height] }; })",
	);

/** Moves the mouse off the rail: a hovered row shows its fold's chevron in its icon's place. */
const mouseAway = () => page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 700 });
const hover = async (selector: string) => {
	const { x, y, width, height } = await page.browser.box(selector);
	await page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + width / 2, y: y + height / 2 });
};

/** Waits until nothing in what `selector` matches still moves into place, and it is fully opaque. */
const rested = (selector: string) =>
	page.browser.wait(
		`(() => { const e = ${q(selector)}; return e !== null && getComputedStyle(e).opacity === "1"` +
			' && e.getAnimations({ subtree: true }).every((each) => each.playState !== "running"); })()',
	);

/**
 * Waits until what `selector` matches stands where it stood a few frames ago: a drawer sliding in moves its rows by
 * no animation the page could be asked about, and a press on a row still moving lands on its neighbour.
 */
const inPlace = (selector: string) =>
	page.browser.evaluate(
		`new Promise((resolve) => { let last = ""; let same = 0; const look = () => { const box = ${q(selector)}.getBoundingClientRect();` +
			' const now = box.x + "," + box.y; same = now === last ? same + 1 : 0; last = now;' +
			" if (same >= 5) resolve(true); else requestAnimationFrame(look); }; look(); })",
	);

/** Saves the page as `<name>.png` in `PROJECTS_SHOTS`, where that is given, once `still` has come to rest. */
async function shot(name: string, still = "body"): Promise<void> {
	if (SHOTS === undefined) return;
	await rested(still);
	await page.browser.screenshot(join(SHOTS, `${name}.png`));
}

/**
 * The projects' page of `viewport` in `scheme`, its rail drawn (a phone's drawer opened); on a screen of `sharp` device
 * pixels to one of the page's, set before the page loads: its stylesheets ask once.
 */
async function at(viewport: Viewport, scheme: Scheme, sharp = 1): Promise<void> {
	const b = page.browser;
	await b.size(viewport);
	const { width, height } = viewport;
	if (!viewport.phone)
		await b.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: sharp, mobile: false });
	await b.colorScheme(scheme);
	await page.open(`/at/w/${piThemes}`);
	await b.wait(`${q(row(rocketLab))} !== null`);
	if (viewport.phone) {
		await b.click("[data-coding-rail-open]");
		await b.wait(shown(row(rocketLab)));
		await inPlace(row(rocketLab));
	} else await mouseAway();
}

/** Opens the picker of `project` from its row's ⋯ with presses, once the row's menu is drawn. */
async function openPicker(project: WorkspaceId, phone: boolean): Promise<void> {
	const b = page.browser;
	if (!phone) await hover(row(project));
	await b.click(more(project));
	await b.click(`[data-coding-action="${CHANGE}"]`);
	await b.wait(shown(`[data-projects-icon-picker="${project}"]`));
	await rested(PICKER);
}

/**
 * Opens the picker of `project` with the keyboard alone: to its row with Tab, as a person without a mouse gets there,
 * its menu with Shift+F10, down to the item and Enter. Leaves the menu's items as `window.projectsMenuItems`.
 */
async function openPickerWithKeys(project: WorkspaceId): Promise<void> {
	const b = page.browser;
	await pressUntil("Tab", `document.activeElement?.dataset.codingRow === "${project}"`, 40);
	await press("F10", SHIFT);
	await b.wait(shown("[data-coding-menu] [data-coding-action]"));
	await b.evaluate(
		'window.projectsMenuItems = [...document.querySelectorAll("[data-coding-menu] [data-coding-action]")].map((each) => each.textContent)',
	);
	await pressUntil("ArrowDown", `document.activeElement?.dataset.codingAction === "${CHANGE}"`, 8);
	await press("Enter");
	await b.wait(shown(`[data-projects-icon-picker="${project}"]`));
	await b.wait(`${q(PICKER)}.contains(document.activeElement)`);
}

/** Chooses `glyph` in `color` for `project` with presses and closes the picker with Done. */
async function choose(project: WorkspaceId, glyph: string, color: string, phone = false): Promise<void> {
	const b = page.browser;
	await openPicker(project, phone);
	await b.click(`[data-projects-glyphs] button[aria-label="${glyph}"]`);
	await b.click(`[data-projects-colors] button[aria-label="${color}"]`);
	await b.wait(`${q(CHOICE)}?.textContent === "${glyph} · ${color}"`);
	await b.click("[data-projects-icon-done]");
	await b.wait(`${q(PICKER)} === null`);
}

type Rgb = readonly [number, number, number];
/** A colour's inks: its own, and the two shades scattered through a glyph. */
type Inks = { readonly main: Rgb; readonly light: Rgb; readonly deep: Rgb };
/**
 * The colours the page draws, as sRGB: each glyph colour's inks (from the open picker's swatches), what the rail's
 * rows stand on, and what the shown project's row stands on (every fill behind each, laid one over the other).
 */
const inks = () =>
	page.browser.evaluate<{ colors: Record<string, Inks>; rail: Rgb; selected: Rgb }>(
		`(() => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
			const pen = canvas.getContext("2d", { willReadFrequently: true });
			const laid = (...colors) => { pen.clearRect(0, 0, 1, 1); for (const css of colors) { pen.fillStyle = css; pen.fillRect(0, 0, 1, 1); } return [...pen.getImageData(0, 0, 1, 1).data]; };
			const fill = (swatch, squares) => laid(getComputedStyle(swatch.querySelector(squares)).fill).slice(0, 3);
			const colors = Object.fromEntries([...document.querySelectorAll("[data-projects-colors] svg")].map((swatch) => [swatch.dataset.color,
				{ main: fill(swatch, "rect:not([data-shade])"), light: fill(swatch, 'rect[data-shade="light"]'), deep: fill(swatch, 'rect[data-shade="deep"]') }]));
			const on = (link) => { const fills = [];
				for (let at = link; at !== null; at = at.parentElement) { const fill = getComputedStyle(at).backgroundColor; fills.unshift(fill); if (laid(fill)[3] === 255) break; }
				return laid(...fills).slice(0, 3); };
			return { colors, rail: on(${q(row(garden))}), selected: on(document.querySelector('[data-coding-row][aria-current="page"]')) }; })()`,
	);

/** WCAG 2 contrast of two colours. */
function contrast(one: Rgb, other: Rgb): number {
	const luminance = (color: Rgb) => {
		const [r, g, b] = color.map((value) => {
			const part = value / 255;
			return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
		}) as [number, number, number];
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number];
	return (high + 0.05) / (low + 0.05);
}

/**
 * Every colour's contrast, with the picker open: on the rail and on the shown project's row, which is darker on a
 * light page and lighter on a dark one. Its own ink must hold on both as a picture does (3 to 1). Answers the
 * numbers: on the rail, on the shown row, and the weaker of its two shades there.
 */
async function holds(where: string): Promise<string> {
	const { colors, rail, selected } = await inks();
	assert.deepEqual(Object.keys(colors), [...COLORS]);
	assert.notDeepEqual(selected, rail, "the shown row has a fill of its own");
	const told = COLORS.map((color) => {
		const { main, light, deep } = colors[color]!;
		const on = { rail: contrast(main, rail), row: contrast(main, selected) };
		const shade = Math.min(contrast(light, selected), contrast(deep, selected));
		assert.ok(on.rail >= 3, `${color} on the rail in ${where}: ${on.rail.toFixed(2)} to 1`);
		assert.ok(on.row >= 3, `${color} on the shown row in ${where}: ${on.row.toFixed(2)} to 1`);
		return `${color} ${on.rail.toFixed(2)} / ${on.row.toFixed(2)} / ${shade.toFixed(2)}`;
	});
	return `${where} (rail / shown row / weakest shade on it): ${told.join(", ")}`;
}

/** A glyph as the contact sheet drew it once: its colour's name, the ink of its squares and its box's sides. */
type Drawn = { readonly color: string; readonly ink: string; readonly side: readonly [number, number] };
/** A line of the contact sheet: a glyph in every colour, at the rail's size and four times as large. */
type SheetLine = { readonly glyph: string; readonly small: readonly Drawn[]; readonly large: readonly Drawn[] };

/**
 * Lays every glyph in every colour over the page, at the rail's size and four times as large, on the rail's own
 * background: the picker's glyphs, copied, so each is drawn by the plugin's own stylesheet. The picker must be open.
 * Answers what it drew, line by line.
 */
const laySheet = () =>
	page.browser.evaluate<SheetLine[]>(
		`(() => { const picker = ${q(PICKER)};
			const glyphs = [...picker.querySelectorAll("[data-projects-glyphs] button")];
			const colors = [...picker.querySelectorAll("[data-projects-colors] svg")].map((each) => each.dataset.color);
			let under = ${q(row(garden))};
			while (under !== null && getComputedStyle(under).backgroundColor.endsWith(", 0)")) under = under.parentElement;
			const sheet = document.createElement("div");
			sheet.id = "projects-contact-sheet";
			sheet.style.cssText = "position: fixed; inset: 0; z-index: 2147483647; display: grid; grid-template-columns: repeat(2, max-content); grid-auto-flow: column; grid-template-rows: repeat(16, 84px); gap: 0 40px; padding: 12px; align-content: start; color: var(--semantic-color-text-secondary); font: var(--semantic-typography-ui-tertiary);";
			sheet.style.background = getComputedStyle(under ?? document.body).backgroundColor;
			const lines = [];
			for (const button of glyphs) {
				const line = document.createElement("div");
				line.style.cssText = "display: flex; align-items: center; gap: 4px;";
				const name = document.createElement("span");
				name.textContent = button.getAttribute("aria-label");
				name.style.cssText = "inline-size: 96px;";
				line.append(name);
				const copies = [];
				for (const size of [20, 80]) for (const color of colors) {
					const copy = button.querySelector("svg").cloneNode(true);
					copy.dataset.color = color;
					if (size !== 20) copy.style.inlineSize = copy.style.blockSize = size + "px";
					line.append(copy);
					copies.push(copy);
				}
				sheet.append(line);
				lines.push(copies);
			}
			document.body.append(sheet);
			const drawn = (copy) => { const box = copy.getBoundingClientRect(); return { color: copy.dataset.color,
				ink: getComputedStyle(copy.querySelector("rect:not([data-shade]):not([data-ink])")).fill, side: [box.width, box.height] }; };
			return lines.map((copies) => ({ glyph: copies[0].dataset.projectsGlyph,
				small: copies.slice(0, colors.length).map(drawn), large: copies.slice(colors.length).map(drawn) })); })()`,
	);

describe("a project's own icon in a browser", () => {
	before(async () => {
		if (BROWSER.skip !== false) return;
		folder = await realpath(await mkdtemp(join(tmpdir(), "projects-icons-")));
		page = await openPage({ plugins: [await pluginCopy("projects")], as: machineOwner, viewport: DESKTOP }, context);
		await world();
	});
	after(async () => {
		if (BROWSER.skip !== false) return;
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("leaves a project without one the rail's folder, open while its row is", BROWSER, async () => {
		const b = page.browser;
		await at(DESKTOP, "light");
		// The project shown is open, the others folded: each has the folder Pi draws for that, alone in its place.
		assert.equal(await b.evaluate(`${q(fold(piThemes))}.getAttribute("aria-expanded")`), "true");
		assert.deepEqual(
			(await lead(piThemes)).map(({ kind, outline }) => [kind, outline]),
			[["open", FOLDER.open]],
		);
		const folded = await lead(garden);
		assert.deepEqual(
			folded.map(({ kind, outline }) => [kind, outline]),
			[["closed", FOLDER.closed]],
		);
		// In the icon's box of the row, whole pixels: nothing of it is blurred.
		const [x, y, width, height] = folded[0]!.box;
		assert.deepEqual([width, height, x! % 1, y! % 1], [20, 20, 0, 0]);
		await b.click(fold(garden));
		await b.wait(`${q(fold(garden))}.getAttribute("aria-expanded") === "true"`);
		await mouseAway();
		assert.deepEqual(
			(await lead(garden)).map(({ kind }) => kind),
			["open"],
		);
		await b.click(fold(garden));
		await b.wait(`${q(fold(garden))}.getAttribute("aria-expanded") === "false"`);
		await mouseAway();
		assert.deepEqual(
			(await lead(garden)).map(({ kind }) => kind),
			["closed"],
		);
		assert.deepEqual(b.errors, []);
	});

	it("is chosen, changed and taken away again with the keyboard alone", BROWSER, async () => {
		const b = page.browser;
		await at(DESKTOP, "light");
		const before = { icon: (await lead(garden))[0]!.box, name: await b.box(row(garden)) };
		await openPickerWithKeys(garden);
		const items = await b.evaluate<string[]>("window.projectsMenuItems");
		assert.deepEqual(items.slice(0, 4), ["New…", "Rename", "Change icon…", "Move…"]);
		// The sheet has the focus, and says whose icon it is and that it has none.
		await b.wait(`${q(PICKER)}.contains(document.activeElement)`);
		assert.equal(await b.evaluate(`${q(PICKER)}.getAttribute("role")`), "dialog");
		assert.equal(await b.text(`${PICKER} h2`), "Icon for Garden");
		assert.equal(await b.text(CHOICE), "Folder");
		// Two groups, each named by the words above it.
		const groups = await b.evaluate<string[]>(
			'[...document.querySelectorAll("[data-projects-icon-picker] [role=group]")].map((each) => document.getElementById(each.getAttribute("aria-labelledby")).textContent)',
		);
		assert.deepEqual(groups, ["Icon", "Colour"]);

		await pressUntil("Tab", 'document.activeElement?.closest("[data-projects-glyphs]")', 3);
		assert.equal(await focused("aria-label"), "Rocket");
		await press("ArrowRight");
		assert.equal(await focused("aria-label"), "Flask");
		await press(" ");
		await b.wait(shown(glyphIn(fold(garden), "flask", "accent")));
		assert.equal(await b.text(CHOICE), "Flask · Accent");
		assert.equal(await focused("aria-pressed"), "true");
		// The row is as it was but for the picture: the glyph in the folder's box, the name where it stood.
		assert.deepEqual((await lead(garden))[0], { kind: "glyph", outline: null, box: before.icon });
		assert.deepEqual(await b.box(row(garden)), before.name);
		assert.ok(await b.evaluate(shown(glyphIn(PICKER, "flask", "accent"))), "the sheet's own picture of it");

		await press("Tab");
		assert.equal(await focused("aria-label"), "Accent");
		await press("ArrowRight");
		await press("ArrowRight");
		assert.equal(await focused("aria-label"), "Green");
		await press("Enter");
		await b.wait(shown(glyphIn(fold(garden), "flask", "green")));
		assert.equal(await b.text(CHOICE), "Flask · Green");

		await press("Tab");
		assert.equal(await focused("data-projects-icon-folder"), "", "on Use the folder");
		await press("Enter");
		await b.wait(`${q(`${fold(garden)} [data-projects-glyph]`)} === null`);
		assert.equal(await b.text(CHOICE), "Folder");
		assert.deepEqual(
			(await lead(garden)).map(({ kind, box }) => [kind, box]),
			[["closed", before.icon]],
		);
		// The folder's button has nothing more to do and is off; the keyboard is on Done, not lost with it.
		assert.equal(await b.evaluate(`${q("[data-projects-icon-folder]")}.disabled`), true);
		assert.equal(await focused("data-projects-icon-done"), "");
		// One more, to leave with: the group is entered where the keyboard left it. Escape closes the sheet and the focus
		// is back on the row it came from.
		await pressUntil("Tab", 'document.activeElement?.closest("[data-projects-glyphs]")', 6);
		assert.equal(await focused("aria-label"), "Flask");
		await press(" ");
		await b.wait(shown(glyphIn(fold(garden), "flask", "accent")));
		await b.escape();
		await b.wait(`${q(PICKER)} === null`);
		await b.wait(`document.activeElement?.dataset.codingRow === "${garden}"`);
		// Kept on the server, as the person's own: a page loaded anew shows it.
		await at(DESKTOP, "light");
		await b.wait(shown(glyphIn(fold(garden), "flask", "accent")));
		await mark(garden, IconMark.name, "");
		await b.wait(`${q(`${fold(garden)} [data-projects-glyph]`)} === null`);
		assert.deepEqual(b.errors, []);
	});

	it("is entered on the chosen glyph, and all four arrows move through its grid", BROWSER, async () => {
		const b = page.browser;
		await mark(garden, IconMark.name, writeIcon({ glyph: "chip", color: "green" }));
		await at(DESKTOP, "light");
		await b.wait(shown(glyphIn(fold(garden), "chip", "green")));
		await openPickerWithKeys(garden);
		const label = () => focused("aria-label");
		// Tab enters a group on what is chosen in it, as a group of one choice is entered.
		await pressUntil("Tab", 'document.activeElement?.closest("[data-projects-glyphs]")', 3);
		assert.equal(await label(), "Chip");
		// Chip is the fourth of the second row of eight: Flag below it, Gem below that, Wrench above it.
		for (const [key, lands] of [
			["ArrowDown", "Flag"],
			["ArrowDown", "Gem"],
			["ArrowDown", "Gem"],
			["ArrowUp", "Flag"],
			["ArrowUp", "Chip"],
			["ArrowUp", "Wrench"],
			["ArrowUp", "Wrench"],
			["End", "Heart"],
			["Home", "Rocket"],
			["ArrowDown", "Star"],
			["ArrowRight", "House"],
			["ArrowUp", "Flask"],
		] as const) {
			await press(key);
			assert.equal(await label(), lands, `${key} to ${lands}`);
		}
		await press("End", CTRL);
		assert.equal(await label(), "Bell");
		await press("Home", CTRL);
		assert.equal(await label(), "Rocket");
		// Moving chose nothing.
		assert.equal(await b.text(CHOICE), "Chip · Green");
		await press("Tab");
		assert.equal(await label(), "Green");
		// Back into the glyphs: on the chosen one again, not where the arrows had left the focus.
		await press("Tab", SHIFT);
		assert.equal(await label(), "Chip");
		// A press with the mouse takes the glyph pressed, whichever is chosen.
		await b.click('[data-projects-glyphs] button[aria-label="Moon"]');
		await b.wait(shown(glyphIn(fold(garden), "moon", "green")));
		assert.equal(await label(), "Moon");
		await b.escape();
		await b.wait(`${q(PICKER)} === null`);
		await mark(garden, IconMark.name, "");
		assert.deepEqual(b.errors, []);
	});

	it("says a choice the server refuses, and shows what is kept", BROWSER, async () => {
		const b = page.browser;
		const scratch = await server(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const input = { folder: ids.folder(folder) };
			return (
				await makeWorkspace(
					things,
					Project,
					{ workspace: await things.pi({}, ctx), name: "Scratch", input, by },
					ctx,
				)
			).workspace;
		});
		await at(DESKTOP, "light");
		await openPicker(scratch, false);
		await b.click('[data-projects-glyphs] button[aria-label="Star"]');
		await b.wait(shown(glyphIn(fold(scratch), "star", "accent")));
		// Gone under the open sheet: the next choice has no project to be kept on.
		const pi = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		await asOwner(async (ctx) => {
			await withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!.removeWorkspace(
				{ workspace: scratch },
				ctx,
			);
		});
		await b.wait(`${q(row(scratch))} === null`);
		await b.click('[data-projects-glyphs] button[aria-label="Heart"]');
		await b.wait(shown(`${PICKER} [role="alert"]`));
		assert.notEqual(await b.text(`${PICKER} [role="alert"]`), "");
		// Back to the last one the server kept, in the sheet's words and its picture.
		await b.wait(`${q(CHOICE)}?.textContent === "Star · Accent"`);
		assert.ok(await b.evaluate(shown(glyphIn(PICKER, "star", "accent"))));
		await b.click("[data-projects-icon-done]");
		await b.wait(`${q(PICKER)} === null`);
		assert.deepEqual(b.errors, []);
	});

	it(
		"keeps the last of several quick choices, also with Done pressed while they are on their way",
		BROWSER,
		async () => {
			const b = page.browser;
			await at(DESKTOP, "light");
			await openPicker(garden, false);
			// Three choices and Done in one turn of the page: no answer of the server's can come between them, so the first
			// is out and the others wait as the sheet closes.
			await b.evaluate(
				`(() => { const picker = ${q(PICKER)};` +
					' for (const name of ["Star", "Heart", "Moon"]) picker.querySelector("[data-projects-glyphs] button[aria-label=" + name + "]").click();' +
					' picker.querySelector("[data-projects-icon-done]").click(); })()',
			);
			await b.wait(`${q(PICKER)} === null`);
			await b.wait(shown(glyphIn(fold(garden), "moon", "accent")));
			// And it is the one the server has: a page loaded anew shows it, and the picker opens on it with nothing to say.
			await at(DESKTOP, "light");
			await b.wait(shown(glyphIn(fold(garden), "moon", "accent")));
			await openPicker(garden, false);
			assert.equal(await b.text(CHOICE), "Moon · Accent");
			assert.equal(await b.evaluate(`${q(`${PICKER} [role="alert"]`)} === null`), true);
			await b.click("[data-projects-icon-folder]");
			await b.wait(`${q(`${fold(garden)} [data-projects-glyph]`)} === null`);
			await b.click("[data-projects-icon-done]");
			await b.wait(`${q(PICKER)} === null`);
			assert.deepEqual(b.errors, []);
		},
	);

	it("is chosen with presses at desktop width, and stands in the rail in its colour", BROWSER, async (t) => {
		const b = page.browser;
		await at(DESKTOP, "light");
		await choose(piThemes, "Rocket", "Coral");
		// Done gave the focus back to the ⋯ the menu was opened from.
		assert.equal(await focused("aria-label"), "Actions for Pi themes");
		await choose(fieldNotes, "Book", "Green");
		await choose(rocketLab, "Flask", "Violet");
		for (const scheme of SCHEMES) {
			await at(DESKTOP, scheme);
			for (const [project, glyph, color] of [
				[piThemes, "rocket", "coral"],
				[fieldNotes, "book", "green"],
				[rocketLab, "flask", "violet"],
			] as const)
				await b.wait(shown(glyphIn(fold(project), glyph, color)));
			assert.deepEqual(
				(await lead(garden)).map(({ kind }) => kind),
				["closed"],
			);
			// Drawn for the eye alone: the row's name says what it is.
			assert.equal(
				await b.evaluate(`${q(`${fold(piThemes)} [data-projects-glyph]`)}.getAttribute("aria-hidden")`),
				"true",
			);
			await shot(`icons-rail-desktop-${scheme}`);
			await openPicker(garden, false);
			assert.equal(await b.evaluate(`${q("[data-projects-icon-folder]")}.disabled`), true, "the folder is chosen");
			await b.click('[data-projects-glyphs] button[aria-label="Leaf"]');
			await b.click('[data-projects-colors] button[aria-label="Amber"]');
			await b.wait(shown(glyphIn(fold(garden), "leaf", "amber")));
			t.diagnostic(await holds(`Pi's own ${scheme}`));
			await shot(`icons-picker-desktop-${scheme}`);
			await b.click("[data-projects-icon-folder]");
			await b.wait(`${q(`${fold(garden)} [data-projects-glyph]`)} === null`);
			await b.click("[data-sheet-close]");
			await b.wait(`${q(PICKER)} === null`);
		}
		assert.deepEqual(b.errors, []);
	});

	it("draws every glyph in every colour, with and without a sharp screen's hairline", BROWSER, async () => {
		const b = page.browser;
		const sheet = { width: 1560, height: 1380, phone: false };
		for (const scheme of SCHEMES) {
			for (const sharp of [1, 2]) {
				await at(sheet, scheme, sharp);
				await openPicker(garden, false);
				const lines = await laySheet();
				// Every glyph once, each in the six colours in turn: at the rail's size as the stylesheet alone sizes it,
				// and four times that.
				assert.deepEqual(
					lines.map(({ glyph }) => glyph),
					[...GLYPHS],
				);
				// A colour's ink is one in every glyph, and no two colours share one.
				const inks = lines[0]!.small.map(({ ink }) => ink);
				assert.equal(new Set(inks).size, COLORS.length, inks.join(" | "));
				for (const { glyph, small, large } of lines) {
					assert.deepEqual(
						small,
						COLORS.map((color, at) => ({ color, ink: inks[at], side: [20, 20] })),
						glyph,
					);
					assert.deepEqual(
						large,
						COLORS.map((color, at) => ({ color, ink: inks[at], side: [80, 80] })),
						glyph,
					);
				}
				// A square and its hairline are whole pixels on a sharp screen; a screen without them has squares that touch.
				const side = await b.evaluate<string>(
					'getComputedStyle(document.querySelector("#projects-contact-sheet rect")).width',
				);
				assert.equal(side, sharp === 2 ? "0.75px" : "1px");
				await shot(`icons-contact-${scheme}-${sharp}x`);
				await b.evaluate('document.querySelector("#projects-contact-sheet").remove()');
				await b.click("[data-sheet-close]");
				await b.wait(`${q(PICKER)} === null`);
			}
		}
		assert.deepEqual(b.errors, []);
	});

	it(
		"draws in the system's own colours where a person has forced them, and outlines the chosen ones",
		BROWSER,
		async () => {
			const b = page.browser;
			await mark(garden, IconMark.name, writeIcon({ glyph: "flask", color: "coral" }));
			await at(DESKTOP, "light");
			/** The inks of the squares in what `selector` matches, each with its opacity, and the colour of the text there. */
			const squares = (selector: string) =>
				b.evaluate<{ text: string; inks: string[] }>(
					`(() => { const glyph = ${q(selector)}; return { text: getComputedStyle(glyph).color,` +
						' inks: [...new Set([...glyph.querySelectorAll("rect")].map((each) => getComputedStyle(each).fill + " " + getComputedStyle(each).fillOpacity + (each.dataset.ink ?? "")))].sort() }; })()',
				);
			/** Whether what `selector` matches has a line drawn around it. */
			const lined = (selector: string) => b.evaluate<string>(`getComputedStyle(${q(selector)}).outlineStyle`);
			const inRail = glyphIn(fold(garden), "flask", "coral");
			const chosen = '[data-projects-glyphs] button[aria-pressed="true"]';
			await b.wait(shown(inRail));
			// As Pi draws it: the coral and its shades, none of them the text's colour; the chosen glyph told by its fill.
			const usual = await squares(inRail);
			assert.ok(
				usual.inks.length >= 3 && !usual.inks.some((ink) => ink.startsWith(usual.text)),
				usual.inks.join(" | "),
			);
			await openPicker(garden, false);
			assert.equal(await lined(chosen), "none");
			await b.click("[data-sheet-close]");
			await b.wait(`${q(PICKER)} === null`);

			await b.call("Emulation.setEmulatedMedia", {
				features: [
					{ name: "prefers-color-scheme", value: "light" },
					{ name: "forced-colors", value: "active" },
				],
			});
			await b.wait('matchMedia("(forced-colors: active)").matches');
			// Every square in the colour the system gives the text there; the second ink the same, half as strong.
			const forced = await squares(inRail);
			assert.deepEqual(forced.inks, [`${forced.text} 0.5second`, `${forced.text} 1`]);
			await hover(row(garden));
			await b.click(more(garden));
			await b.click(`[data-coding-action="${CHANGE}"]`);
			await b.wait(shown(`[data-projects-icon-picker="${garden}"]`));
			await rested(PICKER);
			// A background says nothing there: what is chosen has a line around it, in each group.
			assert.equal(await lined(chosen), "solid");
			assert.equal(await lined('[data-projects-colors] button[aria-pressed="true"]'), "solid");
			assert.equal(await lined('[data-projects-glyphs] button[aria-pressed="false"]'), "none");
			await shot("icons-forced-colours");
			await b.click("[data-sheet-close]");
			await b.wait(`${q(PICKER)} === null`);
			await b.colorScheme("light");
			await mark(garden, IconMark.name, "");
			assert.deepEqual(b.errors, []);
		},
	);

	// Last: a page that was a phone's keeps a phone's pointer, and is no desktop again.
	it("is chosen from the row's sheet on a phone, which shows it at its head", BROWSER, async () => {
		const b = page.browser;
		await mark(piThemes, IconMark.name, writeIcon({ glyph: "rocket", color: "coral" }));
		for (const scheme of SCHEMES) {
			await mark(garden, IconMark.name, "");
			await at(PHONE, scheme);
			await openPicker(garden, true);
			// Wide and tall enough for a finger, as the host's own rows and buttons are in a sheet.
			const sizes = await b.evaluate<[number, number][]>(
				`[...${q(PICKER)}.querySelectorAll("button")].map((each) => { const box = each.getBoundingClientRect(); return [box.width, box.height]; })`,
			);
			assert.equal(sizes.length, GLYPHS.length + COLORS.length + 2);
			for (const [width, height] of sizes)
				assert.ok(width >= 32 && height >= 40, `a target of ${width} by ${height}`);
			await b.click('[data-projects-glyphs] button[aria-label="Leaf"]');
			await b.click('[data-projects-colors] button[aria-label="Green"]');
			await b.wait(`${q(CHOICE)}?.textContent === "Leaf · Green"`);
			await rested(PICKER);
			await shot(`icons-picker-phone-${scheme}`);
			await b.click("[data-projects-icon-done]");
			await b.wait(`${q(PICKER)} === null`);
			assert.equal(await focused("aria-label"), "Actions for Garden");
			// A phone's rail shows a place's fold where a desktop's shows its icon: the row's sheet is where it stands.
			await b.click(more(garden));
			await b.wait(shown(glyphIn("[data-coding-menu-sheet]", "leaf", "green")));
			await rested("[data-coding-menu-sheet]");
			await shot(`icons-rail-phone-${scheme}`);
			await b.escape();
			await b.wait(`${q("[data-coding-menu-sheet]")} === null`);
		}
		assert.deepEqual(b.errors, []);
	});
});

describe("a project's own icon with Bots on", () => {
	const BOT = "ronsanzone.bots.bot";
	before(async () => {
		if (BROWSER.skip !== false) return;
		folder = await realpath(await mkdtemp(join(tmpdir(), "projects-icons-bots-")));
		page = await openPage(
			{ plugins: [await pluginCopy("projects"), await pluginCopy("bots")], as: machineOwner, viewport: DESKTOP },
			context,
		);
		await world();
		await mark(fieldNotes, IconMark.name, writeIcon({ glyph: "book", color: "green" }));
		// A bot that had an icon before it became one.
		await mark(rocketLab, IconMark.name, writeIcon({ glyph: "flask", color: "violet" }));
		await mark(rocketLab, BOT, true);
	});
	after(async () => {
		if (BROWSER.skip !== false) return;
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("shows a bot's figure for a bot and the icon in Bots' Projects group", BROWSER, async () => {
		const b = page.browser;
		const PROJECTS = "[data-bots-projects]";
		for (const scheme of SCHEMES) {
			await at(DESKTOP, scheme);
			await b.wait(shown(`[data-bot="${rocketLab}"] [data-bot-face]`));
			assert.equal(await b.evaluate(`${q(`[data-bot="${rocketLab}"] [data-projects-glyph]`)} === null`), true);
			await b.wait(shown(glyphIn(`${PROJECTS} ${fold(fieldNotes)}`, "book", "green")));
			assert.equal(
				await b.evaluate(`${q(`${PROJECTS} ${row(rocketLab)}`)} === null`),
				true,
				"a bot is no project row",
			);
			// A bot's face never rests: it blinks.
			await shot(`icons-bots-desktop-${scheme}`, PROJECTS);
		}
		// Both plugins' items in a project's menu, and the picker from Bots' group.
		await hover(`${PROJECTS} ${row(garden)}`);
		await b.click(`${PROJECTS} div:has(> ${row(garden)}) [data-coding-more]`);
		await b.wait(shown('[data-coding-menu] [data-coding-action="ronsanzone.bots.show-as-bot"]'));
		await b.click(`[data-coding-menu] [data-coding-action="${CHANGE}"]`);
		await b.wait(shown(`[data-projects-icon-picker="${garden}"]`));
		await rested(PICKER);
		await b.click('[data-projects-glyphs] button[aria-label="Leaf"]');
		await b.wait(shown(glyphIn(`${PROJECTS} ${fold(garden)}`, "leaf", "accent")));
		await b.click("[data-projects-icon-done]");
		await b.wait(`${q(PICKER)} === null`);
		assert.deepEqual(b.errors, []);
	});
});

describe("a project's own icon in the Themes plugin's themes", () => {
	before(async () => {
		if (BROWSER.skip !== false) return;
		folder = await realpath(await mkdtemp(join(tmpdir(), "projects-icons-themes-")));
		page = await openPage(
			{ plugins: [await pluginCopy("projects"), await pluginCopy("themes")], as: machineOwner, viewport: DESKTOP },
			context,
		);
		await world();
		await mark(piThemes, IconMark.name, writeIcon({ glyph: "rocket", color: "coral" }));
		await mark(fieldNotes, IconMark.name, writeIcon({ glyph: "book", color: "green" }));
		await mark(rocketLab, IconMark.name, writeIcon({ glyph: "flask", color: "violet" }));
		// Glacier Mint is the plugin's light theme as it comes; Basalt Shore is chosen.
		await asOwner(async (ctx) => {
			await (await ctx.get(MyPreferences, { key: "ronsanzone.themes.dark" })).set(
				{ version: 1, value: "basalt-shore" },
				ctx,
			);
		});
	});
	after(async () => {
		if (BROWSER.skip !== false) return;
		await page?.close(context);
		await rm(folder, { recursive: true, force: true });
	});

	it("holds against the sidebar in Glacier Mint and in Basalt Shore", BROWSER, async (t) => {
		const b = page.browser;
		for (const [scheme, theme, canvas] of [
			["light", "Glacier Mint", "rgb(240, 249, 246)"],
			["dark", "Basalt Shore", "rgb(20, 24, 26)"],
		] as const) {
			await at(DESKTOP, scheme);
			// The theme is on the page: its canvas, not Pi's own.
			await b.wait(`getComputedStyle(document.body).backgroundColor === "${canvas}"`);
			await b.wait(shown(glyphIn(fold(piThemes), "rocket", "coral")));
			await openPicker(garden, false);
			t.diagnostic(await holds(theme));
			await shot(`icons-theme-${scheme}`);
			await b.click("[data-sheet-close]");
			await b.wait(`${q(PICKER)} === null`);
		}
		assert.deepEqual(b.errors, []);
	});
});
