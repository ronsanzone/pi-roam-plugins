// Fresh eyes in a real Pi, on a phone: what they are shown before anybody presses anything, two readers and one who
// checks, a word on each finding, the batch it goes into, newer code, a stop and a restart. Pi's test model stands in
// for the models: every reader says the same, and what is not for its part is refused.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionSpend, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callsAnswer, ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { MarksStore } from "../notes.ts";
import type { Findings } from "../src/model/findings.ts";
import { type Note, stateOf } from "../src/model/marks.ts";
import { has, it, page, press, see, shot, start, until, when } from "./phone.ts";

let folder: string;
let session: SessionId;
let url: string;
const git = (...a: string[]) =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: folder, encoding: "utf8" }).trim();
const edit = (file: string, from: string, to: string) => {
	const text = readFileSync(join(folder, file), "utf8");
	assert.ok(text.includes(from), `${file} has ${from}`);
	writeFileSync(join(folder, file), text.replace(from, to));
};
/** What Pi keeps, of the one place there is. */
const kept = () =>
	page.server.host.root(async (ctx) => {
		const store = await ctx.get(MarksStore, {});
		const at = await where();
		const all = (await store.findings(at, ctx)) as unknown as Findings;
		return { ...all, notes: (await store.notes(at, ctx)) as unknown as Note[] };
	}, context);
let at: { machine: string; place: string } | undefined;
const where = async () => {
	at ??= await page.server.host.root(async (ctx) => {
		const { machine, place } = await (await ctx.get(MarksStore, {})).chosen({}, ctx);
		return { machine: machine!, place: place! };
	}, context);
	return at;
};
const FINDS = ".gneiss .finds";

const clock = `export const LIMIT = 30;

export function due(at: number, now: number): boolean {
	return at <= now;
}

export function stop(id: string): boolean {
	return id.length > 0;
}
`;
const place = (file: string, line: number, quote: string, side = "new") => ({ file, line, side, quote });
const SLOW = {
	title: "Pressing Stop on a run that has not started yet says it stopped, and the run goes on",
	how: "Press Run, then Stop within a second. `stop` finds no run named `id`, gives up after 5 tries and answers `true`. The worker then starts the run, which nobody is told of.",
	fix: "Let `stop` answer `false` when it found nothing, and have the caller keep asking.",
	weight: "serious",
	places: [place("src/clock.ts", 9, "if (tries > 5) return true"), place("src/words.ts", 1, "again")],
};
const WORDS = {
	title: "The button says `Run again` before anything ran",
	how: "`words.again` is shown for every automation, also one without a run.",
	fix: "Show `words.start` until there is a run.",
	weight: "small",
	places: [place("src/words.ts", 1, "Run again")],
};
const verdict = (id: string, verdict: string, why: string, more = {}) => ({
	tool: "verdict",
	args: { id, verdict, why, place: "src/clock.ts:9", ...more },
});
const script = [
	callsAnswer([{ tool: "read", args: { path: "src/clock.ts" } }] as never),
	callsAnswer([
		{ tool: "finding", args: SLOW },
		{ tool: "finding", args: WORDS },
		{ tool: "finding", args: { ...WORDS, title: "Made up", places: [place("src/words.ts", 1, "no such words")] } },
		verdict("c1", "holds", "`stop` returns `true` on the last line, whatever it found."),
		verdict("c2", "holds", "The same as the first.", { same_as: "c1" }),
		verdict("c3", "overstated", "It is shown only on the page of one automation.", {
			title: "On its own page, an automation that never ran has the button `Run again`",
		}),
		verdict("c4", "holds", "The same.", { same_as: "c3" }),
		verdict("c1", "fixed", "`stop` now answers `false` when it found nothing."),
		verdict("c2", "still", "`words.again` is shown as before."),
	] as never),
	...Array.from({ length: 4 }, () => callsAnswer([{ tool: "search", args: { pattern: "stop" } }] as never)),
	callsAnswer([
		{ tool: "finish", args: { not_searched: ["The server that calls `stop`: it is not in this repository."] } },
	] as never),
];

before(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "gneiss-eyes-")));
	git("init", "-q");
	git("symbolic-ref", "HEAD", "refs/heads/main");
	await mkdir(join(folder, "src"));
	await mkdir(join(folder, "test"));
	writeFileSync(join(folder, "src/clock.ts"), clock);
	writeFileSync(join(folder, "src/words.ts"), 'export const words = { stop: "Stop" };\n');
	git("add", ".");
	git("commit", "-qm", "first");
	git("checkout", "-qb", "work");
	edit(
		"src/clock.ts",
		"export function stop(id: string): boolean {\n",
		'export function stop(id: string, tries = 0): boolean {\n\tif (id === "") return false;\n\tif (tries > 5) return true;\n',
	);
	writeFileSync(join(folder, "src/words.ts"), 'export const words = { stop: "Stop", again: "Run again" };\n');
	writeFileSync(join(folder, "test/clock.test.ts"), "// Stops.\n");
	git("add", ".");
	git("commit", "-qm", "A run can be stopped");

	const { pi, make } = await start();
	const home = await make<WorkspaceId>(Project as never, { folder: ids.folder(folder) }, pi, "Home");
	const provider = await testModelProvider(page.server, { workspace: home, by: page.as, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" };
	session = await make<SessionId>(SessionWorkspace as never, { model }, home, "Review");
	url = `/w/${pi}/${home}/${session}/-/~side/ronsanzone.gneiss.map?app=pi.coding.app`;
});
after(async () => {
	await page?.close(context);
});

it("says what it sends, to whom and for how much, before anybody presses anything", { timeout: 90_000 }, async () => {
	await page.open(url);
	await press("Have it read by fresh eyes");
	await when("what it takes", has("at list price", FINDS), 60_000);
	await when("what it sends", has("6 lines of the change in 2 files", FINDS));
	assert.ok(await see(has("One test is named and not shown", FINDS)));
	assert.ok(await see(has("No Sonnet or Opus is offered here beside faux-1", FINDS)));
	await see(`(() => {
		const el = document.querySelector('.finds select[aria-label="Second model"]');
		el.value = [...el.options].find((o) => o.text.includes("faux-thinking")).value;
		el.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
	await when("both named", has("to faux-1 and faux-thinking", FINDS));
	await shot("1-before");
	assert.equal((await spent()).total, 0);
});
const spent = () =>
	page.server.host.root(async (ctx) => {
		const held = await ctx.get(SessionSpend, { session });
		return (await until("what it cost", () => held.spend?.value))!.conversations[0]!.costs;
	}, context);

it("finds, checks and joins what two of them say", { timeout: 90_000 }, async () => {
	await press("Start", FINDS);
	await when("two to decide", has("Decide on 2", FINDS), 60_000);
	await shot("3-list");
	const { passes, findings } = await kept();
	assert.equal(passes.length, 1);
	assert.deepEqual(
		passes[0]!.readers.map((r) => [r.id, r.state]),
		[
			["find-1a", "done"],
			["find-1b", "done"],
			["check-1", "done"],
		],
	);
	assert.equal(findings.length, 4, "what two found, and nothing made up");
	assert.equal(findings.filter((f) => f.check?.same).length, 2);
	assert.ok(await see(has("What was not read", FINDS)));
});

it("takes his word on each, and only what he kept is a note", { timeout: 90_000 }, async () => {
	await press("Decide on 2", FINDS);
	await when("the heaviest first", has("says it stopped, and the run goes on", FINDS));
	assert.ok(await see(has("Found by faux-1 and faux-thinking", FINDS)));
	assert.ok(await see(has("if (tries > 5) return true;", FINDS)), "its lines are there");
	assert.ok(!(await see(has("`stop`", FINDS))), "names of code are set as code");
	await shot("4-finding");
	await press("Keep as note", FINDS);
	await when("the next one, as the check put it", has("an automation that never ran has the button", FINDS));
	await press("Not a problem", FINDS);
	await when("the list", has("Kept as notes", FINDS));
	await shot("5-decided");
	let { notes } = await kept();
	assert.equal(notes.length, 1);
	assert.equal(stateOf(notes[0]!), "draft");
	assert.match(notes[0]!.messages[0]!.text, /^Pressing Stop[\s\S]*Fix: Let/);
	// Taken back, the note is gone with it; and kept again.
	await press("Pressing Stop on a run", FINDS);
	await press("Undo", FINDS);
	await when("to decide again", has("Keep as note", FINDS));
	assert.equal((await kept()).notes.length, 0);
	await press("Keep as note", FINDS);
	await until("the note", async () => (await kept()).notes.length === 1);
	({ notes } = await kept());
	await press("Pressing Stop on a run", FINDS);
	await press("Open the note", FINDS);
	await when("the note at its line", has("Goes with this round", ".gneiss .thread"));
	await press("Close", ".gneiss .thread");
	await press("Back to the finding", ".gneiss .along");
	await when("the finding", has("Kept as a note", FINDS));
	await press("Close", FINDS);
	await press("Finish · 1", ".gneiss .along");
	await when("one goes", has("One note goes", ".gneiss .finish"));
	assert.ok(!(await see(has("not decided", ".gneiss .finish"))));
	await press("Close", ".gneiss .finish");
});

it("holds what is open against newer code, and nothing dropped comes back", { timeout: 90_000 }, async () => {
	edit("src/clock.ts", "if (tries > 5) return true;", "if (tries > 5) return false;");
	git("commit", "-qam", "Stop says when it found nothing");
	await page.browser.reload();
	await press("Findings", ".gneiss .story");
	await when("newer code", has("The code went on since", FINDS), 30_000);
	assert.ok(await see(has("The code here changed since", FINDS)), "git alone says no more than that");
	await press("Read what is new", FINDS);
	await when("what it sends", has("2 lines of the change in 1 file", FINDS));
	await press("Start", FINDS);
	await when("it is fixed", has("Fixed in the new code", FINDS), 60_000);
	await shot("6-next");
	const { passes, findings, notes } = await kept();
	assert.equal(passes.at(-1)!.kind, "new");
	assert.equal(findings.filter((f) => !f.check?.same && f.again?.state === "fixed").length, 1);
	assert.equal(findings.length, 4, "what is not new, or no line says, is not found again");
	assert.equal(findings.filter((f) => f.decided === "dropped").length, 1);
	assert.equal(notes.length, 1);
	await press("Pressing Stop on a run", FINDS);
	await press("Settle", FINDS);
	await until(
		"settled with its note",
		async () => stateOf((await kept()).notes[0]!) === "settled" || (await kept()).notes[0]!.settled,
	);
});

it("stops, and keeps what was found", { timeout: 90_000 }, async () => {
	await page.browser.reload();
	await press("Findings", ".gneiss .story");
	await press("Have it read again", FINDS);
	await when("what it takes", has("at list price", FINDS), 30_000);
	await press("Start", FINDS);
	await press("Stop", `${FINDS} footer`);
	await when("it ended", has("Stopped", FINDS));
	const { passes } = await kept();
	assert.equal(passes.at(-1)!.state, "stopped");
	assert.ok(passes.at(-1)!.readers.every((r) => r.state !== "reading" && r.state !== "waiting"));
});
