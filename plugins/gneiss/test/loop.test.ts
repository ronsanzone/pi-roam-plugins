// A review from the word that it is ready to its approval, in a real Pi: an agent that hands the work to a thread of its
// session, which works in a worktree of its own; a range whose end moves; what is said and not true, edits nobody asked
// for, an agent at work and one that stops half way; on a phone. Pi's test model stands in for the models, and does what
// the test lays into a folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import type { Loop } from "../src/model/loop.ts";
import { type Note, stateOf } from "../src/model/marks.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.GNEISS_SHOTS;
const T = (name: string) => `ronsanzone__gneiss__tools__${name}`;
/** Each step stands on the one before, so after one that failed none is tried. */
let broke = false;
const it = (name: string, options: { timeout: number }, run: () => Promise<void>) =>
	test(name, options, async (t) => {
		if (broke) return t.skip("one before it failed");
		broke = true;
		await run();
		broke = false;
	});
const PHONE = { width: 390, height: 844, phone: true };

let page: OpenedPage;
let folder: string;
let thread: string;
let laid: string;
let range: string;
let url: string;
let other: SessionId;
let provider: string;
let coder: string;
const see = <T>(e: string) =>
	Promise.race([
		page.browser.evaluate<T>(e),
		new Promise<never>((_, fail) =>
			setTimeout(fail, 10_000, new Error(`the page hangs at ${e.slice(0, 300)}`)).unref(),
		),
	]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(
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
const when = (what: string, e: string, ms?: number) => until(what, () => see<boolean>(`Boolean(${e})`), ms);
const has = (text: string, within = ".gneiss") =>
	`[...document.querySelectorAll(${JSON.stringify(within)})].some((e) => e.innerText.includes(${JSON.stringify(text)}))`;
const button = (text: string, within: string) =>
	`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((b) => b.innerText.includes(${JSON.stringify(text)}) && !b.disabled)`;
const press = async (text: string, within = ".gneiss") => {
	await when(`a button ${text} in ${within}`, button(text, within));
	await see(`${button(text, within)}.click()`);
};
async function shot(name: string) {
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

/** What an agent does next, `main` or the thread: one call of a tool, whose answer comes back. */
let calls = 0;
async function agent<T>(who: "main" | "thread", tool: string, args: object): Promise<T> {
	const name = String(++calls).padStart(4, "0");
	const file = join(laid, who, `${name}.json`);
	writeFileSync(`${file}.part`, JSON.stringify({ name, tool, args }));
	renameSync(`${file}.part`, file);
	const answer = join(laid, who, `${name}.answer`);
	await until(`${who}'s ${tool}`, () => existsSync(answer), 60_000);
	await wait(50);
	return JSON.parse(readFileSync(answer, "utf8")) as T;
}
/** Ends its turn, and any that begins by what waited for it. */
const rest = async (who: "main" | "thread", once = false) => {
	const file = join(laid, who, "9999.json");
	do {
		writeFileSync(file, "{}");
		await wait(1500);
	} while (!once && !existsSync(file));
	rmSync(file, { force: true });
};
const relay = (who: string) => `const dir = ${JSON.stringify(join(laid, who))};
for (;;) {
	const { output } = await tools.bash({ command: \`until ls \${dir}/*.json >/dev/null 2>&1; do sleep 0.1; done; f=$(ls \${dir}/*.json | head -1); cat $f; rm $f\` });
	const { name, tool, args } = JSON.parse(output.trim());
	if (!tool) return "over";
	let answer;
	try { answer = await tools[tool](args); } catch (error) { answer = { failed: String(error) }; }
	await tools.write({ path: \`\${dir}/\${name}.answer\`, content: JSON.stringify(answer ?? null) });
}`;

const git = (cwd: string, ...a: string[]) =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const edit = (cwd: string, file: string, from: string, to: string) => {
	const text = readFileSync(join(cwd, file), "utf8");
	assert.ok(text.includes(from), `${file} has ${from}`);
	writeFileSync(join(cwd, file), text.replace(from, to));
};
/** What Pi keeps of it. */
const kept = (of: SessionId = session) =>
	page.server.host.root(async (ctx) => {
		const store = await ctx.get(MarksStore, {});
		const [loop] = (await store.loopsOf({ session: of as string }, ctx)) as unknown as Loop[];
		if (!loop) return undefined;
		const notes = (await store.notes({ machine: loop.machine, place: loop.id }, ctx)) as unknown as Note[];
		const key = loop.last?.key;
		const sent = key ? await store.written({ machine: loop.machine, place: loop.id, key }, ctx) : {};
		return { loop, notes, text: sent.text ?? "" };
	}, context);
let session: SessionId;
/** Somebody writes in the chat. */
const tell = (text: string) =>
	page.server.host.root(async (ctx) => {
		const author = { kind: "person", person: page.as.person, name: page.as.name } as never;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
	}, context);

const clock = `export const LIMIT = 60;

export function due(at: number, now: number): boolean {
	return at <= now;
}

export function stop(id: string, tries = 0): boolean {
	const held = ask(id);
	if (!held && tries < 5) return stop(id, tries + 1);
	return held;
}

function ask(id: string): boolean {
	return id.length > 0;
}

export const reasons = [
	"stopped",
	"lost",
	"late",
	"failed",
	"asked",
	"gone",
	"held",
	"moved",
	"none",
];

export function message(seconds: number): string {
	return "It took longer than it may.";
}
`;

before(async () => {
	laid = await realpath(await mkdtemp(join(tmpdir(), "gneiss-laid-")));
	await mkdir(join(laid, "main"));
	await mkdir(join(laid, "thread"));
	folder = await realpath(await mkdtemp(join(tmpdir(), "gneiss-loop-")));
	git(folder, "init", "-q");
	git(folder, "symbolic-ref", "HEAD", "refs/heads/main");
	await mkdir(join(folder, "src"));
	writeFileSync(join(folder, "src/clock.ts"), "export const LIMIT = 30;\n");
	writeFileSync(join(folder, "src/words.ts"), 'export const words = { stop: "Stop" };\n');
	writeFileSync(join(folder, "README.md"), "# Clock\n");
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "first");
	writeFileSync(join(folder, "src/clock.ts"), clock);
	writeFileSync(join(folder, "src/words.ts"), 'export const words = { stop: "Stop", again: "Run again" };\n');
	writeFileSync(
		join(folder, "README.md"),
		"# Clock\n\nStops what takes too long. A run that was cut off isn't run again.\n",
	);
	git(folder, "commit", "-qam", "A run can be stopped");
	range = `${git(folder, "rev-parse", "--short", "HEAD~1")}..main`;
	thread = `${folder}-thread`;
	git(folder, "worktree", "add", "-q", "-b", "fixes", thread);

	process.env.GNEISS_CACHE = await mkdtemp(join(tmpdir(), "gneiss-cache-"));
	const plugin = join(await realpath(await mkdtemp(join(tmpdir(), "gneiss-plugin-"))), "pi");
	await mkdir(plugin);
	for (const name of await readdir(ROOT))
		if (/\.(tsx?|json|css)$|^(dist|src)$/.test(name) && name !== "package-lock.json")
			await cp(join(ROOT, name), join(plugin, name), { recursive: true });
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
	const make = <T>(kind: never, input: object, workspace: WorkspaceId, name: string) =>
		page.server.host.root(
			async (ctx) =>
				(await makeWorkspace(await ctx.get(Things, {}), kind, { workspace, name, input, by } as never, ctx))
					.workspace as T,
			context,
		);
	const home = await make<WorkspaceId>(Project as never, { folder: ids.folder(folder) }, pi, "Home");
	const turns = (who: string) =>
		Array.from({ length: 20 }, () => [callAnswer("codemode", { code: relay(who) }), "Done."]).flat();
	const models = (who: string) =>
		testModelProvider(page.server, { workspace: home, by: page.as, name: who, script: turns(who) }, context);
	provider = await models("main");
	coder = await models("thread");
	const room = (name: string) =>
		make<SessionId>(
			SessionWorkspace as never,
			{ model: { provider, model: ids.model("faux-1"), thinking: "off" } },
			home,
			name,
		);
	session = await room("Clock");
	other = await room("Later");
	url = `/w/${pi}/${home}/${session}`;
});
after(async () => {
	await page?.close(context);
});

const map = () => `${url}/-/~side/ronsanzone.gneiss.map/-/-?app=pi.coding.app`;
/** What the page asks for meanwhile goes nowhere, as in a tunnel, and then the link breaks. */
const cut = async (during: () => Promise<void>) => {
	await see(`(window.__drop = true)`);
	await during();
	await wait(600);
	await see(`(window.__drop = false, window.__links.forEach((l) => l.close()), 1)`);
};
const write = async (text: string) => {
	await when("the field", `document.querySelector(".gneiss .thread textarea")`);
	await page.browser.type(".gneiss .thread textarea", text);
};
/** Touches the number of a line. */
const tapLine = async (file: string, line: number) => {
	let was = 0;
	const at = await until(`line ${line} of ${file}`, async () => {
		const now = await see<{ x: number; y: number } | false>(`(() => {
			for (const e of document.querySelectorAll(".gneiss diffs-container")) {
				if (!e.shadowRoot.querySelector("[data-title]")?.textContent.includes(${JSON.stringify(file)})) continue;
				const n = [...e.shadowRoot.querySelectorAll('[data-column-number="${line}"]')].find((n) => n.dataset.lineType !== "change-deletion");
				if (!n) return false;
				const s = n.getBoundingClientRect(), c = e.closest(".code").getBoundingClientRect();
				if (s.top < c.top + 60 || s.bottom > c.bottom - 5) { e.closest(".code").scrollTop += s.top - c.top - 140; return false; }
				return { x: s.left + s.width / 2, y: s.top + s.height / 2 };
			}
			return false;
		})()`);
		const still = now && now.y === was;
		was = now ? now.y : 0;
		return still && now;
	});
	// The code takes no touch for a moment after it scrolled.
	await wait(400);
	const point = { ...at, radiusX: 4, radiusY: 4, id: 1 };
	await page.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
	await wait(40);
	await page.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};

it(
	"an agent's word that it is ready leaves a card, and opens the review where none is up",
	{ timeout: 90_000 },
	async () => {
		await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `window.__links=[];window.WebSocket=class extends WebSocket{constructor(...a){super(...a);window.__links.push(this)}send(m){if(!window.__drop)super.send(m)}};window.__csp=[];document.addEventListener("securitypolicyviolation",(e)=>window.__csp.push([e.effectiveDirective,e.blockedURI,e.sample].join(" ")));`,
		});
		await page.open(`${url}?app=pi.coding.app`);
		await when("the chat", `document.querySelector("[contenteditable], textarea")`);
		await tell("Ask me for a review.");
		const said = await agent<{ review: string; round: number; next: string }>("main", T("ready"), {
			change: range,
			title: "A run can be stopped",
			summary: "A run that takes too long is stopped. Look at how often it is asked.",
		});
		assert.equal(said.round, 1);
		assert.match(said.next, /End your turn/);
		// Nothing can be called ready in the name of a review that is not there.
		const wrong = await agent<{ failed?: string }>("main", T("ready"), { review: "0000000000000000", summary: "x" });
		assert.match(wrong.failed ?? "", /no review/);
		await rest("main");
		await when("the card", `document.querySelector("[data-gneiss-ready]")`);
		await shot("1-card");
		await press("Open review", "[data-gneiss-ready]");
		await when("the map", `document.querySelectorAll(".gneiss .card").length > 1`);
		assert.match(await see<string>("location.pathname"), /review:|review%3A/);
	},
);

it("lines are chosen by touch, and notes only collect", { timeout: 90_000 }, async () => {
	await press("clock.ts", ".gneiss .card");
	await press("Code", ".gneiss .reader nav");
	await tapLine("clock.ts", 9);
	await when("what is chosen", has("Line 9", ".gneiss .picked"));
	await tapLine("clock.ts", 11);
	await when("more of it", has("Lines 9–11", ".gneiss .picked"));
	await shot("2-lines");
	if (!(await see(`Boolean(document.querySelector(".gneiss .picked"))`))) {
		await tapLine("clock.ts", 9);
		await tapLine("clock.ts", 11);
	}
	await press("Add note", ".gneiss .picked");
	await write("Wait between the tries, or it asks five times at once.");
	// Typed and not added, it is there again after the page went.
	await wait(300);
	await page.browser.reload();
	await press("Notes", ".gneiss .along");
	await press("Not added yet", ".gneiss .tray");
	await when("the words", `document.querySelector(".gneiss .thread textarea")?.value.startsWith("Wait between")`);
	await shot("3-note");
	await press("Add note", ".gneiss .thread");
	await when("one waits", has("Finish · 1", ".gneiss .along"));
	for (const [line, text] of [
		[30, "Say what the limit was."],
		[4, "Should this be < and not <=?"],
	] as const) {
		if (!(await see(`Boolean(document.querySelector(".gneiss .reader"))`))) await press("clock.ts", ".gneiss .card");
		if (await see(`Boolean(${button("Code", ".gneiss .reader nav")})`)) await press("Code", ".gneiss .reader nav");
		await tapLine("clock.ts", line);
		await press("Add note", ".gneiss .picked");
		await write(text);
		await press("Add note", ".gneiss .thread");
	}
	await when("three wait", has("Finish · 3", ".gneiss .along"));
	const state = await kept();
	assert.deepEqual(state!.notes.map(stateOf), ["draft", "draft", "draft"]);
});

it("a note that could not be saved is not lost, and not shown as if it were", { timeout: 90_000 }, async () => {
	await tapLine("clock.ts", 14);
	await press("Add note", ".gneiss .picked");
	await write("Trim it first.");
	await cut(() => press("Add note", ".gneiss .thread"));
	await when("that it is not saved", has("Your note could not be saved", ".gneiss .news"), 40_000);
	await when("three, as before", has("Finish · 3", ".gneiss .along"));
	await press("Show", ".gneiss .news");
	await when("the words", `document.querySelector(".gneiss .thread textarea")?.value === "Trim it first."`);
	await press("Add note", ".gneiss .thread");
	await when("four", has("Finish · 4", ".gneiss .along"));
	await until("four kept", async () => (await kept())!.notes.length === 4, 20_000);
	await press("Trim it first", ".gneiss .code");
	await press("Take out", ".gneiss .thread");
	await until("three kept", async () => (await kept())!.notes.length === 3);
	if (await see(`Boolean(document.querySelector(".gneiss .float"))`)) await press("Close", ".gneiss .float");
	await press("All read", ".gneiss .reader .title");
});

it("finished while the agent is at work, twice and with a reload, it arrives once", { timeout: 90_000 }, async () => {
	await tell("Do something else meanwhile.");
	await press("Finish", ".gneiss .along");
	await when("the sheet", has("3 notes go back", ".gneiss .finish"));
	await page.browser.type(".gneiss .finish textarea", "Nearly there.");
	await shot("4-finish");
	// What changed on the way to a phone held sideways and back: nothing.
	await page.browser.size({ width: 844, height: 390, phone: true });
	await wait(600);
	await when(
		"the sheet, held sideways",
		`document.querySelector(".gneiss .finish textarea")?.value === "Nearly there."`,
	);
	await page.browser.size(PHONE);
	await wait(600);
	// The agent still has its turn: two presses in a row, and the page goes.
	await see(`(() => { const b = ${button("Send", ".gneiss .finish")}; b.click(); b.click(); })()`);
	// Cut off before it was written down, nothing was sent and nothing is lost; after that, it goes out once.
	await wait(120);
	await page.browser.reload();
	await when("the map back", `document.querySelector(".gneiss .along")`);
	await wait(1000);
	if (!(await kept())!.loop.last) {
		await press("Finish · 3", ".gneiss .along");
		await when(
			"the word still there",
			`document.querySelector(".gneiss .finish textarea")?.value === "Nearly there."`,
		);
		await press("Send", ".gneiss .finish");
		await until("it written down", async () => (await kept())!.loop.last !== undefined);
		await page.browser.reload();
	}
	const sent = await until("the round in the chat", async () => {
		const now = await kept();
		if (now?.loop.last && !now.loop.last.arrived && (await see(`Boolean(${button("Send it again", ".gneiss")})`)))
			await press("Send it again");
		return now?.loop.last?.arrived ? now : undefined;
	});
	assert.deepEqual(sent.notes.map(stateOf), ["sent", "sent", "sent"]);
	assert.equal(sent.loop.state, "away");
	await when("who has it", has("With the main agent", ".gneiss .along"));
	// Sent once more under its name, as a page would that did not hear of it, it is the same one.
	await page.server.host.root(async (ctx) => {
		await (await ctx.get(SessionControl, { session })).send(
			{
				text: sent.text,
				author: { kind: "person", person: page.as.person, name: page.as.name } as never,
				entry: { kind: "ronsanzone.gneiss.note", data: {} },
				requestId: `gneiss:${sent.loop.last!.key}`,
				conversation: sent.loop.to.conversation as never,
			},
			ctx,
		);
	}, context);
	assert.match(sent.text, /Nearly there\./);
	assert.match(sent.text, new RegExp(`It looks at \`${range.replaceAll(".", "\\.")}\``));
	assert.equal(sent.text.match(/^## /gm)!.length, 3);
	await shot("5-away");
	// What was asked meanwhile, then the review.
	await rest("main", true);
	await press("Chat", "body").catch(() => {});
	await when("the message, once", `document.querySelectorAll("[data-gneiss-sent]").length === 1`);
	await page.open(map().replace("/-/-?", `/${encodeURIComponent(`review:${sent.loop.id}`)}/-?`));
	await when("the map again", `document.querySelector(".gneiss .along")`);
});

const names = async () => (await kept())!.notes.map((n) => n.id.slice(0, 8));
it(
	"a thread does the work in a worktree of its own, and its word is held against git",
	{ timeout: 120_000 },
	async () => {
		const [tries, limit, equal] = (await names()) as [string, string, string];
		const spawned = await agent<{ name?: string; failed?: string }>("main", "pi__subagents__tools__spawn", {
			name: "fixes",
			task: "Do the review.",
			model: { provider: coder, model: "faux-1", thinking: "off" },
			location: { folder: thread },
		});
		assert.equal(spawned.failed, undefined, spawned.failed);
		// Handed on, it rests; the thread is at it, so nobody has stopped.
		await rest("main");
		await wait(9000);
		assert.equal(await see(has("stopped without", ".gneiss")), false);
		edit(
			thread,
			"src/clock.ts",
			"if (!held && tries < 5) return stop(id, tries + 1);",
			"if (!held && tries < 5) return pause() && stop(id, tries + 1);",
		);
		edit(thread, "src/words.ts", "Run again", "Start again");
		git(thread, "commit", "-qam", "Waits between the tries");
		const review = (await kept())!.loop.id;
		const notes = [
			{ note: tries, did: "fixed", text: "It waits a second now.", at: [`${thread}/src/clock.ts:9`] },
			{ note: limit, did: "fixed", text: "The message names the limit.", at: ["src/clock.ts:30"] },
		];
		const early = await agent<{ doubts: string[]; missing: string[]; sees: string }>("thread", T("ready"), {
			review,
			summary: "Waits between the tries.",
			notes,
		});
		// Not on main yet, which is what is read; and one note not spoken of.
		assert.deepEqual([early.doubts.length, early.missing], [2, [equal]]);
		assert.match(early.sees, /\.\.main/);
		git(folder, "merge", "-q", "--ff-only", "fixes");
		// Without the name of the review, the notes say which it is.
		const then = await agent<{ round: number; doubts: string[]; missing: string[] }>("thread", T("ready"), {
			summary: "It waits between the tries, and the message names the limit.",
			notes: [...notes, { note: equal, did: "answered", text: "No: one that is due *now* should run." }],
		});
		assert.deepEqual([then.round, then.doubts.length, then.missing], [2, 1, []]);
		await rest("thread");
		await when("the news", has("Ready again: 1 fixed, 1 answered, 1 to check"), 30_000);
		assert.equal(await see(has("pause()")), false);
		await shot("6-ready-again");
		const now = (await kept())!;
		assert.deepEqual(
			now.loop.ready!.claims.map((c) => c.seen),
			["there", "none", undefined],
		);
		assert.deepEqual(
			now.loop.ready!.unasked.map((e) => e.path),
			["src/words.ts"],
		);
		// Said twice, it stands once in each note.
		assert.deepEqual(
			now.notes.map((n) => n.messages.length),
			[2, 2, 2],
		);
	},
);

it("round two opens on what is new, doubts first, and what nobody asked for apart", { timeout: 90_000 }, async () => {
	await press("Show", ".gneiss .news");
	await when("the round", has("Round 2", ".gneiss .round .title"));
	await when("the doubt", has("Says fixed, nothing changed there", ".gneiss .told-of"));
	assert.match(
		await see<string>(`document.querySelector(".gneiss .told-of > button").innerText`),
		/nothing changed there/,
	);
	const lines = (type: string) =>
		`[...document.querySelectorAll(".gneiss diffs-container")].flatMap((e) => [...e.shadowRoot.querySelectorAll('[data-line-type="${type}"][data-line]')]).map((e) => e.textContent.trim())`;
	await when("the new edits alone", `${lines("change-addition")}.some((l) => l.includes("pause()"))`);
	assert.equal(await see(`${lines("change-addition")}.length`), 2);
	assert.ok(await see(has("No note asked for this", ".gneiss .round")));
	await shot("7-round-two");
	await press("Says fixed", ".gneiss .told-of");
	await when("the note", has("It says fixed, and nothing changed there.", ".gneiss .thread"));
	await shot("8-doubt");
	await page.browser.type(".gneiss .thread textarea", "It is still the old text.");
	await press("Add", ".gneiss .thread form");
	await press("Close", ".gneiss .thread").catch(() => {});
	for (const text of ["Fixed", "Answered"]) {
		await press(text, ".gneiss .told-of");
		await press("Settle", ".gneiss .thread");
		await when("settled", `!document.querySelector(".gneiss .float")`);
	}
	await press("All read", ".gneiss .round .title");
	assert.deepEqual((await kept())!.notes.map(stateOf), ["settled", "draft", "settled"]);
});

it(
	"an agent that stops half way is asked to go on, and approval is no more than that",
	{ timeout: 120_000 },
	async () => {
		await press("Finish", ".gneiss .along");
		await press("Send", ".gneiss .finish");
		await until("round two sent", async () => (await kept())!.loop.round === 2);
		// It begins, and stops without a word.
		edit(folder, "src/clock.ts", '"It took longer than it may."', "`It took longer than ${seconds} seconds.`");
		git(folder, "commit", "-qam", "Names the limit");
		await rest("main");
		await when("word that it stopped, or of newer code", has("Show", ".gneiss .news"), 40_000).catch(() => {});
		if (await see(`Boolean(${button("Show", ".gneiss .news")})`)) await press("Show", ".gneiss .news");
		await when("that it stopped", has("stopped without saying it is ready"), 40_000);
		await shot("9-stopped");
		await press("Ask it to go on", ".gneiss .news");
		await until("that it was asked", async () => (await kept())!.loop.nudged === 1);
		const [, limit] = (await names()) as [string, string];
		const review = (await kept())!.loop.id;
		const done = await agent<{ doubts: string[] }>("main", T("ready"), {
			review,
			summary: "Named now.",
			notes: [{ note: limit, did: "fixed", text: "Now it does.", at: ["src/clock.ts:30"] }],
		});
		assert.deepEqual(done.doubts, []);
		await rest("main");
		await when("ready again", has("Ready again: 1 fixed"), 30_000);
		await press("Show", ".gneiss .news");
		await press("Fixed", ".gneiss .told-of");
		await press("Settle", ".gneiss .thread");
		await when("it settled", `!document.querySelector(".gneiss .float")`);
		await press("Finish", ".gneiss .along");
		await when(
			"approval first",
			`document.querySelector(".gneiss .finish input:checked")?.parentElement.innerText.includes("Approved")`,
		);
		await shot("10-approve");
		await press("Send", ".gneiss .finish");
		await when("approved", has("Approved as it is", ".gneiss .along"));
		const over = (await kept())!;
		assert.equal(over.loop.state, "approved");
		assert.match(over.text, /no permission to merge, push, publish/);
		await shot("11-approved");
		writeFileSync(join(folder, "README.md"), "# Clock\n\nMore.\n");
		git(folder, "commit", "-qam", "More words");
		// With no way to Pi, Show says so, and what is there stays.
		const look = setInterval(() => void see(`(window.dispatchEvent(new Event("focus")), 1)`).catch(() => {}), 500);
		look.unref();
		await when("that it went on", has("Code changed since you approved"), 40_000);
		clearInterval(look);
		await cut(() => press("Show", ".gneiss .news"));
		await when("that it did not work", has("Not done", ".gneiss .news"), 40_000);
		assert.ok(await see(`Boolean(document.querySelector(".gneiss .reader"))`));
		await press("Show", ".gneiss .news");
		await when("the newer code", `!document.querySelector(".gneiss .news")`, 30_000);
		await rest("main");
		assert.deepEqual(await see(`window.__csp`), []);
	},
);

it(
	"where the session is archived, nothing is sent there, and the review goes on in another",
	{ timeout: 90_000 },
	async () => {
		const { id } = (await kept())!.loop;
		await tell("That is all.");
		await agent("main", "pi__sessions__session__archive", {});
		await rest("main");
		await page.open(
			`${url.replace(session as string, other as string)}/-/~side/ronsanzone.gneiss.map/${encodeURIComponent(`review:${id}`)}/-?app=pi.coding.app`,
		);
		await press("Files at the root", ".gneiss .card");
		await press("Note", ".gneiss .reader .title");
		await write("Say more here.");
		await press("Add note", ".gneiss .thread");
		await press("Finish · 1", ".gneiss .along");
		await when("why not back", has("It can’t go back: the session it belongs to is archived", ".gneiss .finish"));
		await press("Send", ".gneiss .finish");
		const now = await until("it in the other session", async () => {
			const found = await kept(other);
			return found?.loop.last?.arrived ? found : undefined;
		});
		assert.deepEqual([now.loop.to.session, now.loop.round, now.loop.state], [other, 4, "away"]);
		assert.match(now.text, /Say more here\./);
	},
);
