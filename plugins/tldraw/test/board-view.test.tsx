// The board's view in a page of a real browser: live by itself when the place is free, never taking it from another
// board nor starting the app without a press, and what it says without Draw and after a refusal. What the desktop app
// would answer is the test's; who may draw is the server's to say.
import assert from "node:assert/strict";
import { it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { answering } from "../../../shared/page-tests/answers.ts";
import { BoardKind, BoardView } from "../contract.ts";

const URL_LIVE = "https://mac.example.ts.net:10001/f/d0#t";

let page: ComponentPage;

type World = { app: "missing" | "stopped" | "running"; other: string | null; live: boolean; refusing?: boolean };

/** A board of the test's `world`, shown to a person with role `as`: a Viewer looks, a Participant draws. */
async function shown(world: World, as: "viewer" | "participant") {
	const calls: string[] = [];
	page = await componentPage({ as, builtIns: ["things", "transcript", "mentions", "preferences"] });
	answering(page, BoardKind.contract, {
		status: async () => ({
			app: world.app,
			open: world.app === "running",
			live: world.live,
			unsaved: false,
			share: world.live ? "s1" : null,
			other: world.other,
		}),
		screenshot: async () => ({ data: "AA==", mimeType: "image/jpeg", width: 1, height: 1 }),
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
	});
	page.show(await page.make(BoardKind, { name: "Plan" }), BoardView);
	return calls;
}

const frame = () => document.querySelector("iframe")?.getAttribute("src") ?? null;

it("goes live by itself while no board is", async () => {
	const calls = await shown({ app: "running", other: null, live: false }, "participant");
	await waitFor(() => assert.equal(frame(), URL_LIVE));
	assert.deepEqual(calls, ["goLive"]);
	assert.deepEqual(page.errors, []);
});

it("leaves another live board alone until pressed", async () => {
	const calls = await shown({ app: "running", other: "Roadmap", live: false }, "participant");
	const button = await page.screen.findByRole("button", { name: "Make live here" });
	await page.screen.findByAltText("Picture of the board");
	assert.deepEqual(calls, []);
	await page.user.click(button);
	await waitFor(() => assert.equal(frame(), URL_LIVE));
});

it("starts a stopped app only when pressed", async () => {
	const calls = await shown({ app: "stopped", other: null, live: false }, "participant");
	const button = await page.screen.findByRole("button", { name: "Start tldraw office" });
	assert.deepEqual(calls, []);
	await page.user.click(button);
	await waitFor(() => assert.equal(frame(), URL_LIVE));
});

it("shows the picture alone without Draw", async () => {
	const calls = await shown({ app: "running", other: null, live: true }, "viewer");
	await page.screen.findByAltText("Picture of the board");
	await page.screen.findByText("You can look at this board, not draw on it.");
	assert.equal(frame(), null);
	assert.deepEqual(calls, []);
});

it("offers a pasted link after a refusal", async () => {
	await shown({ app: "running", other: null, live: false, refusing: true }, "participant");
	await page.screen.findByRole("textbox", { name: "Share link" });
	assert.ok(document.querySelector("[data-error-line]") !== null);
});

it("goes live by itself once the app runs, also after a failed start", async () => {
	const world: World = { app: "stopped", other: null, live: false, refusing: true };
	const calls = await shown(world, "participant");
	await page.user.click(await page.screen.findByRole("button", { name: "Start tldraw office" }));
	await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null));
	// One poll sees it stopped, a later one running.
	await new Promise((resolve) => setTimeout(resolve, 4_500));
	Object.assign(world, { app: "running", refusing: false });
	await waitFor(() => assert.equal(frame(), URL_LIVE), { timeout: 9_000 });
	assert.deepEqual(calls, ["goLive", "goLive"]);
});
