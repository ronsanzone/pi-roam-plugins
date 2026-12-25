// The board's view on page stand-ins: live by itself when the place is free, never taking it from another board nor
// starting the app without a press, and what it says without Draw and after a refusal.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { BoardKind, BoardView } from "../contract.ts";
import web from "../web.tsx";

const pi = ids.workspace("pi");
const board = ids.thing("b1", BoardKind);
const URL_LIVE = "https://mac.example.ts.net:10001/f/d0#t";

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
afterEach(() => page.close(context));

type World = { app: "missing" | "stopped" | "running"; other: string | null; live: boolean; refusing?: boolean };

async function shown(world: World, ticks: ("look" | "draw")[]) {
	const calls: string[] = [];
	const path = standInValue<string>("/Users/a/tldraw/Plan.tldraw");
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: board, kind: BoardKind.name, name: "Plan", ticks }],
			},
			serve: [
				standIn(BoardKind, ({ self }) => ({
					path: () => path.watch(self),
					status: async () => ({
						app: world.app,
						open: world.app === "running",
						live: world.live,
						unsaved: false,
						share: world.live ? "s1" : null,
						other: world.other,
					}),
					screenshot: async () => ({ data: "AA==", mimeType: "image/jpeg", width: 1, height: 1 }),
					read: async () => ({ json: "null" }),
					recipes: async () => ({ json: "[]" }),
					readScript: async () => ({ state: "none" as const, error: null, files: [] }),
					writeScript: async () => ({ state: "applied" as const, error: null, files: [] }),
					run: async () => ({ json: "null" }),
					save: async () => null,
					goLive: async () => {
						calls.push("goLive");
						if (world.refusing) {
							throw invalid("args", "no", {
								message: { namespace: "ronsanzone.tldraw", key: "noShare", params: [] },
							});
						}
						Object.assign(world, { app: "running", live: true, other: null });
						return { url: URL_LIVE, share: "s1" };
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "ronsanzone.tldraw", facet: web }],
			address: `/w/${pi}/t/${board}?view=${BoardView}`,
		},
		context,
	);
	page.render(<Page />);
	return calls;
}

const frame = () => document.querySelector("iframe")?.getAttribute("src") ?? null;

it("goes live by itself while no board is", async () => {
	const calls = await shown({ app: "running", other: null, live: false }, ["look", "draw"]);
	await waitFor(() => assert.equal(frame(), URL_LIVE));
	assert.deepEqual(calls, ["goLive"]);
	assert.deepEqual(page.errors, []);
});

it("leaves another live board alone until pressed", async () => {
	const calls = await shown({ app: "running", other: "Roadmap", live: false }, ["look", "draw"]);
	const button = await page.screen.findByRole("button", { name: "Make live here" });
	await page.screen.findByAltText("Picture of the board");
	assert.deepEqual(calls, []);
	await page.user.click(button);
	await waitFor(() => assert.equal(frame(), URL_LIVE));
});

it("starts a stopped app only when pressed", async () => {
	const calls = await shown({ app: "stopped", other: null, live: false }, ["look", "draw"]);
	const button = await page.screen.findByRole("button", { name: "Start tldraw office" });
	assert.deepEqual(calls, []);
	await page.user.click(button);
	await waitFor(() => assert.equal(frame(), URL_LIVE));
});

it("shows the picture alone without Draw", async () => {
	const calls = await shown({ app: "running", other: null, live: true }, ["look"]);
	await page.screen.findByAltText("Picture of the board");
	await page.screen.findByText("You can look at this board, not draw on it.");
	assert.equal(frame(), null);
	assert.deepEqual(calls, []);
});

it("offers a pasted link after a refusal", async () => {
	await shown({ app: "running", other: null, live: false, refusing: true }, ["look", "draw"]);
	await page.screen.findByRole("textbox", { name: "Share link" });
	assert.ok(document.querySelector("[data-error-line]") !== null);
});

it("goes live by itself once the app runs, also after a failed start", async () => {
	const world: World = { app: "stopped", other: null, live: false, refusing: true };
	const calls = await shown(world, ["look", "draw"]);
	await page.user.click(await page.screen.findByRole("button", { name: "Start tldraw office" }));
	await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null));
	// One poll sees it stopped, a later one running.
	await new Promise((resolve) => setTimeout(resolve, 4_500));
	Object.assign(world, { app: "running", refusing: false });
	await waitFor(() => assert.equal(frame(), URL_LIVE), { timeout: 9_000 });
	assert.deepEqual(calls, ["goLive", "goLive"]);
});
