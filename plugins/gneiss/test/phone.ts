// A real Pi with Gneiss and its test model, on a phone, and what one does there.
import { cp, mkdir, mkdtemp, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.GNEISS_SHOTS;
/** Each step stands on the one before, so after one that failed none is tried. */
let broke = false;
export const it = (name: string, options: { timeout: number }, run: () => Promise<void>) =>
	test(name, options, async (t) => {
		if (broke) return t.skip("one before it failed");
		broke = true;
		await run();
		broke = false;
	});
export const PHONE = { width: 390, height: 844, phone: true };

export let page: OpenedPage;
export type Make = <T>(kind: never, input: object, workspace: WorkspaceId, name: string) => Promise<T>;
/** `root`: an earlier version to begin with, whose folder is then given another by who asks. */
export async function start(root = ROOT): Promise<{ pi: WorkspaceId; make: Make; plugin: string }> {
	process.env.GNEISS_CACHE = await mkdtemp(join(tmpdir(), "gneiss-cache-"));
	const plugin = join(await realpath(await mkdtemp(join(tmpdir(), "gneiss-plugin-"))), "pi");
	await mkdir(plugin);
	for (const name of await readdir(root))
		if (/\.(tsx?|json|css)$|^(dist|src)$/.test(name) && name !== "package-lock.json")
			await cp(join(root, name), join(plugin, name), { recursive: true });
	page = await openPage(
		{
			plugins: [plugin, TEST_MODEL_PROVIDER],
			viewport: PHONE,
			colorScheme: "light",
			as: owner,
			ownServer: "gneiss",
			allowWarnings: "CSP reports are read",
		} as never,
		context,
	);
	const pi = (await page.server.host.root(
		async (ctx) => (await ctx.get(Things, {})).pi({}, ctx),
		context,
	)) as WorkspaceId;
	const by = { kind: "person", person: page.as.person } as const;
	const make: Make = <T>(kind: never, input: object, workspace: WorkspaceId, name: string) =>
		page.server.host.root(
			async (ctx) =>
				(await makeWorkspace(await ctx.get(Things, {}), kind, { workspace, name, input, by } as never, ctx))
					.workspace as T,
			context,
		);
	return { pi, make, plugin };
}
export const see = <T>(e: string) =>
	Promise.race([
		page.browser.evaluate<T>(e),
		new Promise<never>((_, fail) =>
			setTimeout(fail, 10_000, new Error(`the page hangs at ${e.slice(0, 300)}`)).unref(),
		),
	]);
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until<T>(
	what: string,
	look: () => Promise<T | undefined | false> | T | undefined | false,
	ms = 20_000,
): Promise<T> {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		const found = await look();
		if (found) return found;
		await wait(60);
	}
	await page.browser.screenshot("/tmp/gneiss-loop-failed.png");
	const text = await see<string>(
		`document.querySelector(".gneiss")?.innerText.slice(0, 900) ?? document.body.innerText.slice(0, 900)`,
	);
	throw new Error(
		`never: ${what}\non the page: ${text}\nerrors: ${JSON.stringify(page.browser.errors).slice(0, 1500)}`,
	);
}
export const when = (what: string, e: string, ms?: number) => until(what, () => see<boolean>(`Boolean(${e})`), ms);
export const has = (text: string, within = ".gneiss") =>
	`[...document.querySelectorAll(${JSON.stringify(within)})].some((e) => e.innerText.includes(${JSON.stringify(text)}))`;
export const button = (text: string, within: string) =>
	`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((b) => b.innerText.includes(${JSON.stringify(text)}) && !b.disabled)`;
export const press = async (text: string, within = ".gneiss") => {
	await when(`a button ${text} in ${within}`, button(text, within));
	await see(`${button(text, within)}.click()`);
};
export async function shot(name: string) {
	if (!SHOTS) return;
	for (const [size, on] of [
		["phone", PHONE],
		["side", { width: 844, height: 390, phone: true }],
		["desktop", { width: 1440, height: 900, phone: false }],
	] as const) {
		await page.browser.size(on);
		await wait(1200);
		for (const scheme of ["light", "dark"] as const) {
			await page.browser.colorScheme(scheme);
			await wait(350);
			await page.browser.screenshot(`${SHOTS}/${name}-${size}-${scheme}.png`);
		}
	}
	await page.browser.colorScheme("light");
	await page.browser.size(PHONE);
	await wait(1200);
}

export const write = async (text: string) => {
	await when("the field", `document.querySelector(".gneiss .thread textarea")`);
	await page.browser.type(".gneiss .thread textarea", text);
};
/** A finger on it, and off again. */
export const touch = async (at: { x: number; y: number }) => {
	const point = { ...at, radiusX: 4, radiusY: 4, id: 1 };
	await page.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
	await wait(40);
	await page.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
