// The studio on page stand-ins: what it says of a colour, how a change reaches the draft, comments, and what a copy of
// the page leaves out. What its frames look like is a browser's to show.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { withColor } from "../colors.ts";
import { type Draft, DraftKind } from "../contract.ts";
import { copyPage } from "../page-copy.ts";
import { STUDIO_READ, Studio } from "../studio.tsx";
import { hexOf } from "../studio-colors.tsx";
import { themeOf } from "../themes/catalogue.ts";

const pi = ids.workspace("pi");
const thing = ids.thing("d1", DraftKind);
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

let page: PageStandIns;
afterEach(() => page.close(context));

function View() {
	const hold = useThing(DraftKind, pi, thing, STUDIO_READ);
	return hold.kind === "ready" ? <Studio held={hold.held} route={NO_ROUTE} thing={thing} workspace={pi} /> : null;
}

async function opened(ticks: ("read" | "discuss" | "edit")[], over: Partial<Draft> = {}) {
	const start: Draft = { light: null, dark: themeOf("waffle-cat"), from: "waffle-cat", comments: [], ...over };
	const draft = standInValue<Draft>(start);
	let now = start;
	const set = (next: Draft) => {
		now = next;
		draft.set(next);
		return null;
	};
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing, kind: DraftKind.name, name: "Waffle Cat", ticks }],
			},
			serve: [
				standIn(DraftKind, ({ self }) => ({
					draft: () => draft.watch(self),
					setColor: async ({ side, color, value }) => set({ ...now, [side]: withColor(now[side]!, color, value) }),
					setSide: async ({ side, theme }) => set({ ...now, [side]: theme }),
					comment: async ({ about, text }) => {
						const by = { name: "Ann", agent: false };
						return set({
							...now,
							comments: [...now.comments, { id: "c1", about, text, by, at: 0, answers: [], resolved: false }],
						});
					},
					answer: async () => null,
					resolve: async () => null,
				})),
			],
		},
		context,
	);
	page.render(<View />);
	await waitFor(() => assert.ok(document.querySelector("[data-themes-studio]") !== null));
	return { now: () => now, set };
}

const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const hex = () => document.querySelector<HTMLInputElement>("[data-themes-hex]")!;

it("says what Pi draws for a color and which background forced it, and follows a change made elsewhere", async () => {
	const { now, set } = await opened(["read", "edit"]);
	await waitFor(() =>
		assert.match(text('[data-themes-use-of="text-link"]'), /Links#e79a4b3.17 on a pressed row, needs 4.5/),
	);
	set({ ...now(), dark: withColor(now().dark!, "accent", "#6fb7c9") });
	await waitFor(() => assert.equal(hex().value, "#6fb7c9"));
	assert.ok(document.querySelector('[data-themes-use-of="text-link"]') === null);
	await page.user.click(document.querySelector('[data-themes-color="cursor"]')!);
	await waitFor(() => assert.match(text("[data-themes-detail]"), /doesn't draw this color/));
	assert.deepEqual(page.errors, []);
});

it("shows a typed color at once and saves it once it rests, also when another color is picked first", async () => {
	const { now } = await opened(["read", "edit"]);
	await page.user.clear(hex());
	await page.user.type(hex(), "#6FB7C9");
	assert.match(text("[data-themes-detail]"), /Exactly your color: Links/);
	assert.equal(now().dark!.roles.accent, "#c87d2a");
	await page.user.click(document.querySelector('[data-themes-color="danger"]')!);
	await waitFor(() => assert.equal(now().dark!.roles.accent, "#6fb7c9"));
	assert.equal(hexOf("ABC"), "#aabbcc");
	assert.equal(hexOf("#12345"), undefined);
	assert.deepEqual(page.errors, []);
});

it("puts a comment on the color picked", async () => {
	const { now } = await opened(["read", "discuss"]);
	await page.user.type(document.querySelector("[data-themes-say]")!, "Cooler links.");
	await page.user.click(document.querySelector("[data-themes-comment]")!);
	await waitFor(() => assert.match(text("[data-themes-comment-id]"), /Dark, Accent text.*Cooler links/));
	assert.deepEqual(now().comments[0]!.about, { side: "dark", color: "accent" });
	assert.ok(hex().disabled, "who may comment doesn't change colors");
});

it("offers a start for an empty side, and a reader nothing to press", async () => {
	await opened(["read"]);
	await page.user.click(await page.screen.findByRole("button", { name: "Light" }));
	await waitFor(() => assert.match(text("[data-themes-studio]"), /The light side is empty/));
	assert.ok(page.screen.queryByRole("combobox", { name: "Start this side from…" }) === null);
	assert.ok(document.querySelector("[data-themes-say]") === null);
});

it("copies the page without the studio's pane, a frame's address or a hidden row's mark, and keeps the last copy", async () => {
	await opened(["read"]);
	const root = document.createElement("div");
	root.id = "root";
	root.innerHTML = `<div><section data-share="0.6" ><div data-pane-group="a"><p data-seen="">chat</p><iframe src="/w"></iframe></div></section><i></i>
		<section data-share="0.4"><div data-pane-group="b"><div data-themes-studio="">studio</div></div></section></div>`;
	for (const cell of root.querySelectorAll<HTMLElement>("[data-share]")) cell.style.flexGrow = cell.dataset.share!;
	const others = document.querySelectorAll("#root");
	for (const each of others) each.id = "";
	document.body.prepend(root);
	const copy = copyPage()!;
	assert.equal(copy.root.textContent!.trim(), "chat");
	assert.equal(copy.root.querySelector("iframe")!.getAttribute("src"), null);
	assert.ok(copy.root.querySelector("[data-seen], i") === null);
	assert.equal(copy.root.querySelector<HTMLElement>("[data-share]")!.style.flexGrow, "1");
	assert.match(root.textContent!, /studio/, "the page itself is left alone");
	root.innerHTML = `<div data-themes-studio="">studio</div>`;
	assert.ok(copyPage() === copy);
	root.remove();
});
