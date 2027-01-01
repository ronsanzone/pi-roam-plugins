// The whole way in a real Pi of its own: git, the engine, the map, the model's drawing, a question and its answer, a
// change by the agent, a push to a place, the theme. Pi's test model stands in for the model.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, cp, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
import { MarksStore } from "../notes.ts";
import { placeOf, readPlace } from "../place.ts";
import type { Kept, Note } from "../src/model/marks.ts";
import { CLEARED, type Step } from "../src/model/seen.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = "/tmp/gneiss-shots";
let page: OpenedPage;
let folder: string;
let place: string;
let told: string;
let session: SessionId;
let home: WorkspaceId;
let pi: WorkspaceId;
const see = <T>(e: string) => page.browser.evaluate<T>(e);
async function when(what: string, e: string, tries = 300) {
	for (let n = 0; n < tries; n++) {
		if (await see<boolean>(`Boolean(${e})`)) return;
		await new Promise((r) => setTimeout(r, 50));
	}
	await page.browser.screenshot(`${SHOTS}/failed.png`);
	const text = await see<string>(`document.querySelector(".gneiss")?.innerText.slice(0, 600) ?? "no map"`);
	throw new Error(
		`never: ${what}\non the map: ${text}\nerrors: ${JSON.stringify(page.browser.errors).slice(0, 2000)}\ncsp: ${await see(`JSON.stringify(window.__csp ?? [])`)}`,
	);
}
const has = (text: string) => `document.querySelector(".gneiss")?.innerText.includes(${JSON.stringify(text)})`;
const press = (text: string, within = ".gneiss") =>
	see(
		`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((b) => b.innerText.includes(${JSON.stringify(text)})).click()`,
	);
const shot = async (name: string) => {
	await new Promise((r) => setTimeout(r, 900));
	await page.browser.screenshot(`${SHOTS}/${name}.png`);
};

const ATLAS = {
	explain: "Someone is greeted by name.",
	title: "Greetings learn a second name",
	thesis: "A greeting took one name. Now it takes two.",
	layers: [
		{ id: "top", name: "Entry", about: "what callers see" },
		{ id: "base", name: "Base", about: "types" },
	],
	parts: [
		{
			id: "greet",
			name: "Greeter",
			layer: "top",
			role: "Says hello.",
			summary: "Takes a last name too.",
			files: ["greet.ts"],
			show: [],
			watch: "What if the last name is empty?",
		},
		{
			id: "types",
			name: "Person type",
			layer: "base",
			role: "Who is greeted.",
			summary: "Gains a field.",
			files: ["person.ts"],
			show: [],
		},
	],
	links: [{ from: "greet", to: "types", label: "a person", change: "same" }],
	flows: [
		{
			id: "hello",
			name: "Say hello",
			trigger: "someone arrives",
			steps: [
				{ part: "greet", symbol: "greet", text: "Joins the names.", change: "modified" },
				{ part: "types", symbol: "Person", text: "Has the last name.", change: "modified" },
			],
		},
	],
};

const FILM = {
	idea: "A greeting now knows both names.",
	parts: ["greet"],
	scenes: [
		{
			kind: "path",
			title: "Before",
			line: "One name went in.",
			sources: ["greet.ts#greet"],
			stops: [
				{ name: "greet", does: "takes the first name", change: "same" },
				{ name: "Hello", does: "says it", change: "same" },
			],
			say: "One name, one greeting.",
		},
		{
			kind: "become",
			title: "Now",
			line: "Two names go in.",
			sources: ["person.ts#Person"],
			from: [
				{ name: "first", into: 0 },
				{ name: "last", into: 0 },
			],
			to: ["Hello first last"],
			say: "Both are said.",
		},
	],
	look: [{ part: "greet", ask: "What if the last name is empty?" }],
};

const TOUR = {
	title: "Greets people by both names",
	background: "A greeter says hello to a **person**, a record of who someone is.",
	change: "`greet` now says Ada Lovelace where it said Ada.",
	terms: [{ term: "person", means: "The record of who is greeted." }],
	chapters: [
		{
			title: "How a greeting is put together",
			text: "The greeter takes a person and joins the names.\n\n| Name | Said |\n|---|---|\n| first | always |\n| last | since this change |",
			code: [
				{ file: "greet.ts", symbol: "greeting", lead: "This joins the names." },
				{ file: "person.ts", symbol: "Person", line: "last: string;", lead: "The new field." },
			],
			concern: { ask: "What if `last` is empty?", why: "The greeting then ends in a space." },
		},
	],
	skim: [{ what: "The Go server", why: "It does not greet." }],
};

before(async () => {
	await mkdir(SHOTS, { recursive: true });
	folder = await realpath(await mkdtemp(join(tmpdir(), "gneiss-")));
	const git = (...a: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: folder });
	git("init", "-q");
	git("symbolic-ref", "HEAD", "refs/heads/main");
	await writeFile(join(folder, "person.ts"), "export interface Person {\n\tfirst: string;\n}\n");
	await writeFile(
		join(folder, "greet.ts"),
		'import type { Person } from "./person.ts";\n\nexport function greet(p: Person): string {\n\treturn "Hello " + p.first;\n}\n',
	);
	await writeFile(join(folder, "serve.go"), 'package main\n\nfunc serve(port int) string {\n\treturn "up"\n}\n');
	git("add", ".");
	git("commit", "-qm", "first");
	git("checkout", "-qb", "work");
	await writeFile(
		join(folder, "serve.go"),
		'package main\n\n// serve says so.\nfunc serve(port int, tls bool) string {\n\tif tls {\n\t\treturn "up, safely"\n\t}\n\treturn "up"\n}\n' +
			"\n// more\n".repeat(80) +
			"// the end\n",
	);
	await writeFile(join(folder, "person.ts"), "export interface Person {\n\tfirst: string;\n\tlast: string;\n}\n");
	await writeFile(
		join(folder, "greet.ts"),
		'import type { Person } from "./person.ts";\n\nexport function greet(p: Person, loud = false): string {\n\treturn `Hello ${p.first} ${p.last}` + (loud ? "!" : "");\n}\n',
	);

	// A note from when the engine kept them, as a file. The engine Pi runs looks in the same cache, which is this test's.
	process.env.GNEISS_CACHE = await mkdtemp(join(tmpdir(), "gneiss-cache-"));
	const { open } = await import("../src/engine/desk.ts");
	const { review } = await open(folder, "");
	place = review.place;
	const kept: Kept = {
		// Read as it is now.
		read: review.facts.files.filter((f) => f.path === "person.ts").map((f) => `${f.path}@${f.hash}`),
		notes: [
			{
				id: "old",
				anchor: {
					kind: "lines",
					part: "unplaced",
					path: "serve.go",
					side: "new",
					line: 171,
					endLine: 171,
					quote: "// the end\n",
				},
				messages: [{ by: "me", text: "Written before notes moved." }],
			},
		],
	};
	await writeFile(
		join(process.env.GNEISS_CACHE, "reviews", `${review.source.was[0]}.marks.json`),
		JSON.stringify(kept),
	);
	told = join(await mkdtemp(join(tmpdir(), "gneiss-told-")), "note");

	// As Pi installs it: without what only builds and tests need.
	const copy = await realpath(await mkdtemp(join(tmpdir(), "gneiss-plugin-")));
	const plugin = join(copy, "pi");
	await mkdir(plugin);
	for (const name of await readdir(ROOT))
		if (/\.(tsx?|json|css)$|^(dist|src)$/.test(name) && name !== "package-lock.json")
			await cp(join(ROOT, name), join(plugin, name), { recursive: true });
	page = await openPage(
		{
			plugins: [plugin, TEST_MODEL_PROVIDER],
			viewport: { width: 1600, height: 950, phone: false },
			colorScheme: "light",
			as: owner,
			ownServer: "gneiss",
			allowWarnings: "CSP reports are read",
		} as never,
		context,
	);
	pi = (await page.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context)) as WorkspaceId;
	const by = { kind: "person", person: page.as.person } as const;
	const make = <T>(kind: never, input: object, workspace: WorkspaceId, name: string) =>
		page.server.host.root(
			async (ctx) =>
				(await makeWorkspace(await ctx.get(Things, {}), kind, { workspace, name, input, by } as never, ctx))
					.workspace as T,
			context,
		);
	home = await make<WorkspaceId>(Project as never, { folder: ids.folder(folder) }, pi, "Home");
	const provider = await testModelProvider(
		page.server,
		{
			workspace: home,
			by: page.as,
			script: [
				callAnswer("draw_map", ATLAS as never),
				// The agent answers with its tools. A script can't read the message it is sent: the test tells it the note.
				callAnswer("codemode", {
					code: `const { output } = await tools.bash({ command: "until [ -f ${told} ]; do sleep 0.1; done; cat ${told}" });
const place = "${place}", note = output.trim();
await tools.ronsanzone__gneiss__tools__reply({ place, note, text: "It leaves a space at the end: greet joins both names." });
await tools.ronsanzone__gneiss__tools__show({ at: "person.ts#Person" });
return place;`,
				}),
				"Answered on the map.",
				// The explainer: a script that does not hold first, then one that does.
				callAnswer("codemode", {
					code: `const review = "${review.id}";
const film = ${JSON.stringify(FILM)};
const first = await tools.ronsanzone__gneiss__tools__explain({ review, film: { ...film, parts: ["nobody"] } });
const second = await tools.ronsanzone__gneiss__tools__explain({ review, film });
return { first, second };`,
				}),
				"The explainer is there.",
				callAnswer("codemode", {
					code: `const review = "${review.id}";
const first = await tools.ronsanzone__gneiss__tools__tour({ review, tour: ${JSON.stringify(TOUR)} });
if (first.wrong.length !== 1) throw new Error(JSON.stringify(first));
return await tools.ronsanzone__gneiss__tools__tour({ review, places: [{ chapter: 0, place: 0, file: "greet.ts", symbol: "greet", lead: "This joins the names." }] });`,
				}),
				"The tour is there.",
			],
		},
		context,
	);
	session = await make<SessionId>(
		SessionWorkspace as never,
		{ model: { provider, model: ids.model("faux-1"), thinking: "off" } },
		home,
		"Review",
	);
});
after(async () => {
	await page?.close(context);
	await rm(folder, { recursive: true, force: true });
});

it("reads the work in the session's folder and shows it, before any model", { timeout: 90_000 }, async () => {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `window.__csp=[];document.addEventListener("securitypolicyviolation",(e)=>window.__csp.push([e.effectiveDirective,e.blockedURI,e.sample].join(" ")));`,
	});
	await page.open(`/w/${pi}/${home}/${session}/-/~side/ronsanzone.gneiss.map?app=pi.coding.app`);
	await when("the map of files", `document.querySelectorAll(".gneiss .card").length === 3`);
	await when("the offer to draw", has("Have a model draw the real one"));
	await shot("1-files");
});

it(
	"takes over the notes the engine kept, and loses none of those written at the same time",
	{ timeout: 30_000 },
	async () => {
		await when(
			"the old note",
			`[...document.querySelectorAll(".gneiss .along button")].some((b) => b.textContent.trim() === "Notes 1")`,
		);
		const found = await page.server.host.root(async (ctx) => {
			const store = await ctx.get(MarksStore, {});
			const at = { machine: "m", place: "p" };
			const note = (id: string): Note => ({
				id,
				anchor: { kind: "part", part: "x" },
				messages: [{ by: "me", text: id }],
			});
			const say = (id: string) => {
				const { anchor, messages } = note(id);
				return store.change(
					{ ...at, now: 5, op: { do: "say", note: id, anchor, message: messages[0] } as never },
					ctx,
				);
			};
			await Promise.all(Array.from({ length: 40 }, (_, n) => say(`n${n}`)));
			const way = { path: "a", from: "1", to: "2" };
			const adopt = (kept: Kept, taken?: unknown) =>
				store.adopt(
					{
						...{ ...at, was: "before", repo: "r", steps: [way], now: 1 },
						kept: kept as never,
						...(taken === undefined ? {} : { taken: taken as never }),
					},
					ctx,
				);
			const before: Kept = { read: ["a@1"], notes: [note("o1"), note("o2")] };
			// Two pages at once take it over once.
			await Promise.all([adopt(before), adopt(before)]);
			await store.change({ ...at, now: 6, op: { do: "drop", note: "o2" } as never }, ctx);
			// The earlier version ran again and added one: it comes along, and what was removed stays away.
			const { taken } = await store.former({ machine: "m", place: "before" }, ctx);
			await adopt({ ...before, notes: [...before.notes, note("o3")] }, taken);
			const notes = (await store.notes(at, ctx)) as unknown as Note[];
			// The same note in another place is another note.
			const place = "elsewhere";
			const same = { kept: before as never, was: "copy", repo: "r", steps: [], now: 1 };
			await store.adopt({ machine: "m", place, ...same }, ctx);
			const copies = (await store.notes({ machine: "m", place }, ctx)).length;
			const steps = async () =>
				((await store.steps({ ...at, repo: "r", paths: ["a"] }, ctx)) as Step[]).filter((s) => s.to !== CLEARED);
			const held = await steps();
			await store.read({ ...at, place: "q", repo: "r", add: [way], clear: [], now: 9 }, ctx);
			const two = await steps();
			await store.read({ ...at, repo: "r", add: [], clear: ["a"], now: 9 }, ctx);
			return { copies, ids: notes.map((n) => n.id), steps: [held.length, two.length, (await steps()).length] };
		}, context);
		assert.deepEqual([found.ids.length, found.copies], [42, 2]);
		assert.deepEqual(found.ids.slice(0, 2), ["o1", "o3"]);
		assert.deepEqual(found.steps, [1, 2, 1], "the other branch keeps what was read there");
	},
);

it("has the session's model draw the map", { timeout: 60_000 }, async () => {
	for (let n = 0; n < 40 && !(await see(has(ATLAS.title))); n++) {
		await see(
			`[...document.querySelectorAll(".gneiss button")].find((b) => /Have a model|Try again/.test(b.innerText))?.click()`,
		);
		await new Promise((r) => setTimeout(r, 500));
	}
	await when("the model's map", has(ATLAS.title));
	await when(
		"its parts",
		`[...document.querySelectorAll(".gneiss .card .name")].map((e) => e.textContent).sort().join() === "Greeter,Not placed,Person type"`,
	);
	const room = await see<{ w: number; h: number; cards: number }>(
		`(() => { const m = document.querySelector(".gneiss .map").getBoundingClientRect(); return { w: m.width, h: m.height, cards: [...document.querySelectorAll(".gneiss .card")].filter((c) => { const r = c.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(".card") === c; }).length }; })()`,
	);
	assert.ok(room.w > 300 && room.h > 300 && room.cards === 3, JSON.stringify(room));
	await shot("2-drawn");
});

it("opens a part's code, colored in workers, with nothing blocked", { timeout: 60_000 }, async () => {
	await press("Greeter", ".gneiss .card");
	await press("More", ".gneiss .reader .gist");
	await when("its question", has("What if the last name is empty?"));
	await press("Code", ".gneiss nav");
	const spans = `[...document.querySelectorAll(".gneiss diffs-container")].flatMap((e) => [...e.shadowRoot.querySelectorAll("[data-line] span")])`;
	await when("colors", `new Set(${spans}.map((e) => getComputedStyle(e).color)).size > 3`);
	await shot("3-code");
	assert.deepEqual(await see(`window.__csp`), []);
	assert.match(await see<string>("location.pathname"), /~side\/ronsanzone\.gneiss\.map\/-\/greet/);
});

const CODE = `[...document.querySelectorAll(".gneiss diffs-container")].flatMap((e) => [...e.shadowRoot.querySelectorAll("[data-line] span")])`;
it("colors Go too, under Pi's own rules for styles", { timeout: 30_000 }, async () => {
	await press("Close", ".gneiss .reader .title");
	await press("Not placed", ".gneiss .card");
	await press("Code", ".gneiss nav");
	await when("Go's colors", `new Set(${CODE}.map((e) => getComputedStyle(e).color)).size > 4`);
	await shot("3b-go");
	// The exception this plugin once asked for is gone, and nothing misses it.
	const policy = (await fetch(await see<string>("location.origin"))).headers.get("content-security-policy") ?? "";
	assert.doesNotMatch(policy, /style-src-(attr|elem)/);
	assert.deepEqual(await see(`window.__csp`), []);
	await press("Close", ".gneiss .reader .title");
	await press("Greeter", ".gneiss .card");
});

it("opens a note from the list at its line", { timeout: 30_000 }, async () => {
	await press("Close", ".gneiss .reader .title");
	await press("Notes 1", ".gneiss .along");
	await press("Written before notes moved", ".gneiss .tray");
	await when(
		"the note in sight",
		`(() => { const t = document.querySelector(".gneiss .code .thread"); const c = document.querySelector(".gneiss .code"); if (!t) return false; const [a, b] = [t.getBoundingClientRect(), c.getBoundingClientRect()]; return a.top > b.top && a.bottom <= b.bottom + 1; })()`,
	);
	await press("Close", ".gneiss .reader .title");
	await press("Greeter", ".gneiss .card");
});

it(
	"puts a question to the session's agent, who answers in the note and moves the map",
	{ timeout: 60_000 },
	async () => {
		await see(
			`(() => { const make = crypto.randomUUID.bind(crypto); window.__made = []; crypto.randomUUID = () => (window.__made.push(make()), window.__made.at(-1)); })()`,
		);
		await press("Ask this");
		await writeFile(told, await see<string>("window.__made[0]"));
		await when("the message in the chat", `document.querySelector("[data-gneiss-sent]")`);
		await when("the answer in the note", has("It leaves a space at the end"));
		await when(
			"the map where the agent showed it",
			`document.querySelector(".gneiss .reader h2").textContent === "Person type"`,
		);
		await when("the address there", `location.pathname.endsWith("/person.ts~2Person")`);
		await shot("4-answered");
		// In a narrow pane a note must never be a trap: its way out is in reach, and it goes with its part.
		const out = `(() => { const b = [...document.querySelectorAll(".gneiss .float .thread .head button")].at(-1); const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; })()`;
		assert.ok(
			await see(`(document.querySelector(".gneiss .float .said").scrollTop = 1e6, ${out})`),
			"the note's Close is out of reach",
		);
		await press("Close", ".gneiss .reader .title");
		await when("the note gone with its part", `!document.querySelector(".gneiss .float")`);
		await see(`document.querySelectorAll(".gneiss .card .face")[0].click()`);
		await when("a part again", `document.querySelector(".gneiss .reader")`);
	},
);

it("comes back to the same place after a reload", { timeout: 60_000 }, async () => {
	for (const [review, at] of [
		["", undefined],
		["a..b", "x"],
		["https://github.com/o/r/pull/1", "src/a~b/c.ts#D.e"],
	] as const) {
		const value = placeOf(review, at);
		assert.deepEqual(readPlace(value), { review, at });
		assert.doesNotMatch(value, /%2F|%23/);
	}
	await page.open(
		`/w/${pi}/${home}/${session}/-/~side/ronsanzone.gneiss.map/${placeOf("", "greet.ts#greet")}?app=pi.coding.app`,
	);
	await when("the function's part", `document.querySelector(".gneiss .reader h2")?.textContent === "Greeter"`);
	await when("the function", `document.querySelector(".gneiss .inside [data-on]")?.textContent === "greet"`);
	await when(
		"both notes",
		`[...document.querySelectorAll(".gneiss .along button")].some((b) => b.textContent.trim() === "Notes 2")`,
	);
});

it("has the agent write an explainer, which plays and leads into the code", { timeout: 60_000 }, async () => {
	await press("Close", ".gneiss .reader .title");
	await press("More", ".gneiss .story");
	await press("Make an explainer");
	await when("the ask in the chat", `document.body.innerText.includes("Make an explainer of this change.")`);
	await when(
		"the explainer",
		`[...document.querySelectorAll(".gneiss button")].some((b) => b.textContent === "Watch the explainer")`,
	);
	await press("Watch the explainer");
	await when(
		"the last scene",
		`(document.querySelectorAll(".gneiss .track button")[4] ?? { click() {} }, document.querySelector(".gneiss .player h2")?.textContent)`,
	);
	await see(
		`(() => { const b = document.querySelectorAll(".gneiss .track button")[4]; const r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.right - 2, clientY: r.y + 4 })); })()`,
	);
	await when("where to look", has("What if the last name is empty?"));
	const drawn = `(() => { const c = document.querySelector(".gneiss .player canvas"); const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; })()`;
	await when("a picture", `${drawn} > 500`);
	await shot("5-explainer");
	await press("What if the last name is empty?", ".gneiss .player");
	await when("its part", `document.querySelector(".gneiss .reader h2")?.textContent === "Greeter"`);
	assert.deepEqual(await see(`window.__csp`), []);
});

it("has the agent write a tour, which explains with the code beside it", { timeout: 15_000 }, async () => {
	await press("Close", ".gneiss .reader .title");
	await press("Write a tour");
	await when("the ask in the chat", `document.body.innerText.includes("Write a tour of this change.")`);
	await when(
		"the tour",
		`[...document.querySelectorAll(".gneiss button")].some((b) => b.textContent === "Take the tour")`,
	);
	await press("Take the tour");
	await when("the opening", has("where it said Ada"));
	await press("Next", ".gneiss .onward");
	await when("the mended code and the other", `document.querySelectorAll(".gneiss .sight").length === 2`);
	await when(
		"the line to find",
		`[...document.querySelectorAll(".gneiss diffs-container")].some((e) => e.shadowRoot.querySelector("[data-look]")?.textContent.includes("last"))`,
	);
	assert.equal(await see(`document.querySelectorAll(".gneiss .said-here td, .gneiss .inwords td").length >= 4`), true);
	await shot("8-tour");
	assert.deepEqual(await see(`window.__csp`), []);
	await press("Next", ".gneiss .onward");
	await when("what is left", has("It does not greet"));
	await press("Done", ".gneiss .onward");
	await when("the map again", `document.querySelector(".gneiss .story")?.offsetParent`);
});

it("follows the page's colors, not the device's", { timeout: 30_000 }, async () => {
	await press("Greeter", ".gneiss .card");
	await press("Code", ".gneiss nav");
	await when("code", `${CODE}.length > 0`);
	const back = () => see<string>(`getComputedStyle(document.querySelector(".gneiss")).backgroundColor`);
	const scheme = () =>
		see<string>(
			`getComputedStyle(document.querySelector(".gneiss diffs-container").shadowRoot.querySelector("pre")).colorScheme`,
		);
	const light = await back();
	assert.equal(await scheme(), "light");
	await page.browser.colorScheme("dark");
	await shot("6-dark");
	assert.notEqual(await back(), light);
	assert.equal(await scheme(), "dark");
	// A person who chose light, on a device that is dark.
	await see(`(document.documentElement.dataset.colorScheme = "light", 1)`);
	await shot("7-light-on-dark");
	assert.equal(await back(), light);
	assert.equal(await scheme(), "light");
});

const ringOf = (file: string) =>
	`[...document.querySelectorAll(".gneiss .outline .file")].find((b) => b.innerText.includes(${JSON.stringify(file)}))?.querySelector(".ring").dataset.state`;
it("shows what changed since it was read, once asked to, and a commit alone", { timeout: 90_000 }, async () => {
	const git = (...a: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: folder });
	await when("what 0.1 had as read", `document.querySelector(".gneiss .card[data-read] .name")`);
	await when("the file unread", `${ringOf("greet.ts")} === "unread"`);
	// Folding says nothing of reading.
	await see(`document.querySelector(".gneiss .code .fold").click()`);
	await when("still unread", `${ringOf("greet.ts")} === "unread"`);
	await press("All read", ".gneiss .reader");
	await when("read", `${ringOf("greet.ts")} === "read"`);
	await see(`document.querySelector(".gneiss .readbox input").click()`);
	await when("unread again", `${ringOf("greet.ts")} === "unread"`);
	await see(`document.querySelector(".gneiss .readbox input").click()`);
	await when("and read", `${ringOf("greet.ts")} === "read"`);
	git("commit", "-qam", "Greets by both names");
	await appendFile(join(folder, "greet.ts"), "\nexport const later = 1;\n");
	// Somebody comes back to the page.
	const look = setInterval(() => void see(`(window.dispatchEvent(new Event("focus")), 1)`).catch(() => {}), 500);
	look.unref();
	await when("word of it", has("Code changed since you opened this: 1 file"));
	clearInterval(look);
	assert.equal(await see(ringOf("greet.ts")), "read");
	await shot("9-newer");
	// The tour, which has a bar of its own, says so too.
	await press("Close", ".gneiss .reader .title");
	await see(`document.querySelector(".gneiss .stops li button").click()`);
	await when("the tour's bar", `document.querySelector(".gneiss .onward")`);
	await when("word of it there", has("Code changed since you opened this: 1 file"));
	await shot("9-tour-newer");
	await press("Show", ".gneiss .news");
	await when("it shown", `!document.querySelector(".gneiss .news")`);
	await press("To the map", ".gneiss .onward");
	await see(
		`[...document.querySelectorAll(".gneiss .card")].find((c) => c.innerText.includes("greet")).querySelector("button, .face").click()`,
	);
	await when("the file changed since", `${ringOf("greet.ts")} === "changed"`);
	await press("Since you read it", ".gneiss .reader nav");
	const added = `[...document.querySelectorAll(".gneiss diffs-container")].flatMap((e) => [...e.shadowRoot.querySelectorAll('[data-line-type="change-addition"][data-line]')]).map((e) => e.textContent.trim()).filter(Boolean).join()`;
	await when("only the new line", `${added} === "export const later = 1;"`);
	await shot("10-since");
	await see(`document.querySelector(".gneiss .readbox input").click()`);
	await when("read again", `${ringOf("greet.ts")} === "read"`);
	await press("Close", ".gneiss .reader .title");
	await press("Everything", ".gneiss .scope");
	await shot("11-scope");
	await press("Only uncommitted work", ".gneiss .scope");
	await when("the one file", `document.querySelectorAll(".gneiss .card").length === 1`);
	await when("its name", has("Only uncommitted work"));
	// Kept in Pi, not in the page.
	await page.open(
		`/w/${pi}/${home}/${session}/-/~side/ronsanzone.gneiss.map/${placeOf("", "greet.ts")}?app=pi.coding.app`,
	);
	await when("still read after a reload", `${ringOf("greet.ts")} === "read"`);
	// What the explainer shows is no more.
	await writeFile(join(folder, "person.ts"), "export interface Person {\n\tfirst: string;\n}\n");
	await page.open(`/w/${pi}/${home}/${session}/-/~side/ronsanzone.gneiss.map/-/-?app=pi.coding.app`);
	await when("the map", `document.querySelector(".gneiss .card")`);
	await new Promise((done) => setTimeout(done, 500));
	await press("More", ".gneiss .story");
	await when("that the explainer is of earlier code", has("It is of earlier code"));
	await when("a way to a new one", has("Make the explainer again"));
	assert.deepEqual(await see(`window.__csp`), []);
});

it(
	"opens a note as large as a phone, and keeps the words and the place as it is turned",
	{ timeout: 60_000 },
	async () => {
		const size = (width: number, height: number, phone = true) => page.browser.size({ width, height, phone });
		assert.equal(await see(`getComputedStyle(document.querySelector(".gneiss .story")).flexDirection`), "column");
		await size(390, 844);
		await when("the map", `document.querySelector(".gneiss .tools")`);
		await press("Notes", ".gneiss .along");
		await press("What if the last name is empty?", ".gneiss .tray");
		await when("a large note", `document.querySelector(".gneiss .float[data-tall]")`);
		const fills = `(() => { const [f, p] = [".gneiss .float", ".gneiss"].map((s) => document.querySelector(s).getBoundingClientRect()); return Math.abs(f.height - p.height) < 2 && Math.abs(f.width - p.width) < 2; })()`;
		assert.ok(await see(fills));
		await page.browser.type(".gneiss .float textarea", "And a first one?");
		// Pi puts the pane up anew when it gets this much wider.
		await size(844, 390);
		const kept = `document.querySelector(".gneiss .float[data-tall] textarea")?.value === "And a first one?"`;
		await when("the words still there", kept);
		// As when a keyboard takes the rest: the field and its buttons in sight, and some of the thread.
		await size(844, 260);
		await when(
			"room for both",
			`(() => { const [said, field, ask] = [".said", "textarea", "form .main"].map((s) => { const b = document.querySelector(".gneiss .float " + s).getBoundingClientRect(); return Math.min(b.bottom, innerHeight) - b.top; }); return said > 40 && field >= 36 && ask >= 40; })()`,
		);
		await size(844, 390);
		await see(`document.querySelector('.gneiss .float [aria-label="Make it small"]').click()`);
		await when("a small one", `document.querySelector(".gneiss .float:not([data-tall])")`);
		await press("Close", ".gneiss .float");
		await when("it gone", `!document.querySelector(".gneiss .float")`);
		await press("Close", ".gneiss .reader .title");
		await press("Notes", ".gneiss .along");
		await press("What if the last name is empty?", ".gneiss .tray");
		await when("the words back", kept);
		assert.deepEqual(await see(`window.__csp`), []);
		await size(1600, 950, false);
	},
);

// GNEISS_BIG="<folder> <change>": a large change, for the eye and the clock.
const [bigFolder, bigSpec] = (process.env.GNEISS_BIG ?? "").split(" ");
it("holds a large change", { timeout: 120_000, skip: !bigFolder }, async () => {
	const big = (await page.server.host.root(
		async (ctx) =>
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					Project,
					{
						workspace: pi,
						name: "Big",
						input: { folder: ids.folder(bigFolder!) },
						by: { kind: "person", person: page.as.person },
					} as never,
					ctx,
				)
			).workspace,
		context,
	)) as WorkspaceId;
	const other = (await page.server.host.root(
		async (ctx) =>
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{
						workspace: big,
						name: "Big review",
						input: {},
						by: { kind: "person", person: page.as.person },
					} as never,
					ctx,
				)
			).workspace,
		context,
	)) as unknown as SessionId;
	if (process.env.GNEISS_LIGHT) await page.browser.colorScheme("light");
	const start = Date.now();
	await page.open(
		`/w/${pi}/${big}/${other}/-/~side/ronsanzone.gneiss.map/${placeOf(bigSpec === "-" ? "" : (bigSpec ?? ""), process.env.GNEISS_AT)}?app=pi.coding.app`,
	);
	await when("the large map", `document.querySelectorAll(".gneiss .card").length > 5`, 1200);
	console.log("map after", Date.now() - start, "ms");
	await shot("6-big");
	await see(`document.querySelectorAll(".gneiss .card .face")[3].click()`);
	await when("its reader", `document.querySelector(".gneiss .reader")`);
	await press("Code", ".gneiss nav");
	const from = Date.now();
	await when("code", `document.querySelector(".gneiss .reader diffs-container")`);
	console.log("code after", Date.now() - from, "ms");
	await shot("7-big-code");
});
