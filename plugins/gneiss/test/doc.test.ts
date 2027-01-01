// Documents read and commented on as they look, on a phone, in a real Pi: words chosen by touch, what changed since they
// were read, a sentence that was rewritten, a long one, and one that would like to run something.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { has, it, PHONE, page, press, see, shot, start, touch, until, wait, when, write } from "./phone.ts";

let folder: string;
let url: string;
const git = (...a: string[]) =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: folder, encoding: "utf8" }).trim();
const edit = (file: string, from: string, to: string) => {
	const text = readFileSync(join(folder, "docs", file), "utf8");
	assert.ok(text.includes(from), `${file} has ${from}`);
	writeFileSync(join(folder, "docs", file), text.replace(from, to));
};
const GUIDE = `# Automations

An automation runs a prompt at set times. A run that was cut off isn't run again. See [how to stop one](#stopping) and [the docs](https://docs.example/a).

## Stopping

- **Stop** ends the run at once.
- It keeps what was written.
  - Also in a worktree.
- [ ] Ask before it is deleted.

| Setting | Means | Default |
|---|---|---|
| Limit | how long a run may take | 30 min |
| Keep | how many runs stay listed | 20 |

\`\`\`ts
const limit = 30;
stop(run, { after: limit });
\`\`\`

> Runs wait for each other.

The last paragraph says nothing new.
`;
/** The middle of some words as they stand on the screen, scrolled to. */
const at = (within: string, words: string) =>
	until(`${words} in ${within}`, () =>
		see<{ x: number; y: number } | false>(`(() => {
			for (const e of document.querySelectorAll(${JSON.stringify(within)})) {
				const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
				for (let n = walk.nextNode(); n; n = walk.nextNode()) {
					const i = n.data.indexOf(${JSON.stringify(words)});
					if (i < 0) continue;
					n.parentElement.scrollIntoView({ block: "center" });
					const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + ${words.length});
					const b = r.getClientRects()[0];
					return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
				}
			}
			return false;
		})()`),
	);
const tap = async (words: string) => {
	await touch(await at(".gneiss .page [data-leaf]", words));
	await wait(80);
};
/** Selects as the handles on a phone do: from some words to others. */
const select = (from: string, to: string) =>
	see(`(() => {
		const find = (words, end) => { const w = document.createTreeWalker(document.querySelector(".gneiss .page"), NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { const i = n.data.indexOf(words); if (i >= 0 && !n.parentElement.closest("del")) return [n, i + (end ? words.length : 0)]; } throw Error("no " + words); };
		const r = document.createRange(); r.setStart(...find(${JSON.stringify(from)}, false)); r.setEnd(...find(${JSON.stringify(to)}, true));
		const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true;
	})()`);
/** From the map: the document by the name of its card. */
const visit = async (card: string) => {
	if (await see(`Boolean(document.querySelector(".gneiss .reader"))`)) await press("Close", ".gneiss .reader .title");
	await press(card, ".gneiss .card");
};
const inPage = (selector: string) =>
	see<string[]>(
		`[...document.querySelectorAll(${JSON.stringify(`.gneiss .page ${selector}`)})].map((e) => e.textContent)`,
	);

before(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "gneiss-doc-")));
	git("init", "-q");
	git("symbolic-ref", "HEAD", "refs/heads/main");
	mkdirSync(join(folder, "docs"));
	writeFileSync(join(folder, "docs", "GUIDE.md"), GUIDE);
	git("add", ".");
	git("commit", "-qm", "first");
	git("checkout", "-qb", "work");
	edit("GUIDE.md", "at set times", "at set times, or once");
	edit("GUIDE.md", "- [ ] Ask", "- It says so in the chat.\n- [ ] Ask");
	edit("GUIDE.md", "30 min |", "60 min |");
	edit("GUIDE.md", "limit = 30", "limit = 60");
	edit("GUIDE.md", "https://docs.example/a", "https://docs.example/b");
	writeFileSync(
		join(folder, "docs", "odd.md"),
		'# Odd\n\n<script>window.__ran = 1</script>\n\n<img src="https://out.example/a.png" onerror="window.__ran = 2">\n\n![a picture](https://out.example/b.png) and [a link](https://out.example/c) and [worse](javascript:window.__ran=3) <b onclick="window.__ran=4">bold</b>\n\n<iframe src="https://out.example/d"></iframe>\n\n<style>body { display: none }</style>\n',
	);
	const long = Array.from(
		{ length: 900 },
		(_, i) =>
			`## Part ${i}\n\nParagraph ${i} tells of **run ${i}** and what came of it, at some length, so that it breaks.\n\n- one of ${i}\n- two of ${i}\n`,
	).join("\n");
	writeFileSync(join(folder, "docs", "long.md"), long);
	mkdirSync(join(folder, "more"));
	// The map gives the largest files a card each, and the last two share one.
	for (const name of ["one", "two", "n1", "n2", "n3", "n4", "n5", "n6"])
		writeFileSync(
			join(folder, "more", `${name}.md`),
			`# ${name}\n\n[The other](two.md)\n${name[0] === "n" ? "\nMore.\n" : ""}`,
		);
	git("add", ".");
	git("commit", "-qm", "Say what stops");
	const { pi, make } = await start();
	const home = await make<WorkspaceId>(Project as never, { folder: ids.folder(folder) }, pi, "Home");
	const provider = await testModelProvider(
		page.server,
		{ workspace: home, by: page.as, name: "main", script: ["Good."] },
		context,
	);
	const session = await make<SessionId>(
		SessionWorkspace as never,
		{ model: { provider, model: ids.model("faux-1"), thinking: "off" } },
		home,
		"Guide",
	);
	url = `/w/${pi}/${home}/${session}/-/~side/ronsanzone.gneiss.map/-/-?app=pi.coding.app`;
});
after(async () => {
	await page?.close(context);
});

it("a document opens as one reads it, with what changed marked", { timeout: 60_000 }, async () => {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `window.__csp=[];document.addEventListener("securitypolicyviolation",(e)=>window.__csp.push([e.effectiveDirective,e.blockedURI,e.sample].join(" ")));`,
	});
	await page.open(url);
	await visit("docs");
	await when("the document", has("Automations", ".gneiss .page h1"));
	assert.deepEqual(await inPage("ins"), [", or once", "60"]);
	assert.deepEqual(await inPage("del"), ["30"]);
	assert.deepEqual(await inPage('li[data-d="added"]'), ["It says so in the chat."]);
	assert.deepEqual(await inPage('pre [data-d="added"]'), ["const limit = 60;"]);
	assert.deepEqual(await inPage("small.hidden"), ["Leads elsewhere now"]);
	await when("how many", has("5 changes", ".gneiss .doctop"));
	await shot("20-document");
});

it("a finger takes a paragraph, more with a second, or any words", { timeout: 60_000 }, async () => {
	await tap("The last paragraph");
	await when("it", has("“The last paragraph says nothing new.”", ".gneiss .picked"));
	await press("Cancel", ".gneiss .picked");
	await tap("Also in a");
	await tap("It says so");
	await when("both items", has("“Also in a worktree. It says so in the chat.”", ".gneiss .picked"));
	await press("Cancel", ".gneiss .picked");
	// Half a word is the word, and what is struck is not read.
	await select("un that was", "run aga");
	await when("whole words", has("“run that was cut off isn't run again”", ".gneiss .picked"));
	await shot("21-words");
	await select("un that was", "run aga");
	await when("them again", has("“run that was cut", ".gneiss .picked"));
	await press("Add note", ".gneiss .picked");
	await write("Why not?");
	await shot("22-note");
	await press("Add note", ".gneiss .thread");
	await when(
		"the words marked",
		`document.querySelector(".gneiss .page mark[data-note]")?.textContent === "run that was cut off isn't run again"`,
	);
	await when("the note under it", has("Why not?", ".gneiss .page .chip"));
});

it("words in a table, in code and over blocks are chosen alike", { timeout: 60_000 }, async () => {
	for (const [from, to, says, text] of [
		["60", "min", "60 min", "Too long."],
		["stop(run", "limit }", "stop(run, { after: limit }", "What if it is gone?"],
		["Runs wait", "last paragraph", "Runs wait for each other. The last paragraph", "Say both in one."],
	] as const) {
		await select(from, to);
		await when(says, has(`“${says}`, ".gneiss .picked"));
		await press("Add note", ".gneiss .picked");
		await write(text);
		await press("Add note", ".gneiss .thread");
		await when(text, has(text, ".gneiss .page .chip"));
	}
	assert.deepEqual(await inPage("mark"), [
		"run that was cut off isn't run again",
		"60",
		" min",
		"stop(run, { after: limit }",
		"Runs wait for each other.",
		"The last paragraph",
	]);
	await touch(await at(".gneiss .page mark", "60"));
	await when("its note", has("Too long.", ".gneiss .float"));
	await when("the words in it", has("60 min", ".gneiss .float blockquote"));
	await press("Close", ".gneiss .float");
	await shot("23-marked");
	await press("Finish · 4", ".gneiss .along");
	await press("Close", ".gneiss .finish");
});

it("nothing in a document runs, loads or leads away by itself", { timeout: 60_000 }, async () => {
	await visit("odd.md");
	await when("it", has("window.__ran = 1", ".gneiss .page"));
	assert.equal(
		await see(
			`document.querySelectorAll(".gneiss .page :is(script, img, iframe, style, b, [onclick], [onerror], [href], [src])").length`,
		),
		0,
	);
	await touch(await at(".gneiss .page a", "a link"));
	await when("where it leads", has("https://out.example/c", ".gneiss .picked"));
	await shot("24-untrusted");
	await touch(await at(".gneiss .page a", "worse"));
	await when("that one", has("javascript:", ".gneiss .picked"));
	assert.equal(await see(has("Open", ".gneiss .picked")), false);
	await press("Cancel", ".gneiss .picked");
	assert.equal(await see(`window.__ran ?? 0`), 0);
	assert.deepEqual(
		await see(
			`performance.getEntriesByType("resource").map((r) => new URL(r.name).host).filter((h) => h.includes("out.example"))`,
		),
		[],
	);
	assert.deepEqual(await see(`window.__csp`), []);
});

it(
	"documents beside each other are a press away, and a link from one leads to the other",
	{ timeout: 60_000 },
	async () => {
		await visit("more");
		await press("two.md", ".gneiss .names");
		await when("the second", has("two", ".gneiss .page h1"));
		await press("one.md", ".gneiss .names");
		await when("the first", has("one", ".gneiss .page h1"));
		await shot("27-several");
		await touch(await at(".gneiss .page a", "The other"));
		await when("the second by its link", has("two", ".gneiss .page h1"));
	},
);

it("a long one opens soon, and one is where one was after turning the phone", { timeout: 60_000 }, async () => {
	const began = Date.now();
	await visit("long.md");
	await when("its end", `document.querySelectorAll(".gneiss .page .piece").length === 2700`);
	const took = Date.now() - began;
	console.log(`2,700 blocks in ${took} ms`);
	assert.ok(took < 4000);
	await see(`(document.querySelectorAll(".gneiss .page .piece")[1500].scrollIntoView(), 1)`);
	await wait(300);
	const top = `(() => { const p = document.querySelector(".gneiss .page"); const t = p.getBoundingClientRect().top + 4; return [...p.querySelectorAll(".piece")].findIndex((e) => e.getBoundingClientRect().bottom > t); })()`;
	const was = await see<number>(top);
	await page.browser.size({ width: 844, height: 390, phone: true });
	await wait(1200);
	assert.ok(Math.abs((await see<number>(top)) - was) <= 1);
	await page.browser.size(PHONE);
	await wait(1200);
	assert.ok(Math.abs((await see<number>(top)) - was) <= 1);
});

it(
	"read and changed again, only what is new is marked, and a note says its sentence was rewritten",
	{ timeout: 60_000 },
	async () => {
		await visit("docs");
		await press("All read", ".gneiss .reader .title");
		edit("GUIDE.md", "A run that was cut off isn't run again.", "Nothing starts a broken run a second time.");
		edit("GUIDE.md", "nothing new", "nothing new at all");
		git("commit", "-qam", "Other words");
		const look = setInterval(() => void see(`(window.dispatchEvent(new Event("focus")), 1)`).catch(() => {}), 500);
		look.unref();
		await press("Show", ".gneiss .news");
		clearInterval(look);
		await when("the new words", has("a second time", ".gneiss .page ins"));
		assert.equal(await see(has("or once", ".gneiss .page ins")), false);
		await when("two changes", has("2 changes", ".gneiss .doctop"));
		await shot("25-since");
		await press("2 changes", ".gneiss .doctop");
		await press("1 of 2", ".gneiss .doctop");
		await when("the second", has("2 of 2", ".gneiss .doctop"));
		assert.equal(
			await see(`Boolean(document.querySelector('.gneiss .page mark')?.textContent.includes("cut off"))`),
			false,
		);
		await press("Why not?", ".gneiss .page .chip");
		await when("that it was rewritten", has("These words were rewritten. They were:", ".gneiss .float"));
		await when("the words it was about", has("run that was cut off isn't run again", ".gneiss .float blockquote"));
		await shot("26-rewritten");
		await press("Close", ".gneiss .float");
		await press("All changes", ".gneiss .doctop");
		await when("those of before too", has("or once", ".gneiss .page ins"));
		await press("Source", ".gneiss .reader nav");
		await when("the source", `document.querySelector(".gneiss diffs-container")`);
		await press("Rendered", ".gneiss .reader");
		await when("the document again", has("Automations", ".gneiss .page h1"));
		assert.deepEqual(await see(`window.__csp`), []);
	},
);
