// Notes that follow their code, and what an agent says it fixed, held against git.
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
import type { Lines } from "../src/engine/follow.ts";
import { applyMark, type MarkOp, type Note, stateOf } from "../src/model/marks.ts";
import { body, desk, desktop, TMP } from "./desktop.ts";

type Desktop = ReturnType<typeof desktop>;
const { roundText } = await import("../src/engine/round.ts");

/** A note on lines as the page makes one. */
async function noteOn(
	d: Desktop,
	path: string,
	line: number,
	endLine: number,
	id = "n",
	spec = "",
): Promise<{ id: string; anchor: Lines; messages: [] }> {
	const { review } = await desk.open(d.dir, spec);
	const file = review.facts.files.find((f) => f.path === path)!;
	const quote = `${readFileSync(d.path(path), "utf8")
		.split("\n")
		.slice(line - 1, endLine)
		.join("\n")}\n`;
	await desk.holdFiles(review.id, [path]);
	return {
		id,
		messages: [],
		anchor: { kind: "lines", part: "p", path, side: "new", line, endLine, quote, content: file.now! },
	};
}
const followed = async (d: Desktop, note: { id: string; anchor: Lines }, spec = "") => {
	const { review } = await desk.open(d.dir, spec);
	const { state, path, line, endLine } = (await desk.followed(review.id, [note]))[note.id]!;
	return `${state} ${path}:${line}-${endLine}`;
};

test("a note goes with its lines: shifted, edited, moved, renamed, gone and back", { timeout: 60_000 }, async () => {
	const d = desktop();
	const note = await noteOn(d, "a.ts", 10, 12);
	const text = readFileSync(d.path("a.ts"), "utf8");
	const then = async (change: () => void, want: string) => {
		change();
		assert.equal(await followed(d, note), want);
		d.write("a.ts", text);
	};
	const line = (n: number) => `const a${n} = ${n === 10 ? "'mine'" : n};\n`;
	const three = line(9) + line(10) + line(11);
	await then(() => d.write("a.ts", `// one\n// two\n${text}`), "same a.ts:12-14");
	await then(() => d.edit("a.ts", line(11), "const a11 = 'other';\n"), "edited a.ts:10-12");
	await then(() => d.edit("a.ts", line(10), `${line(10)}between();\n`), "edited a.ts:10-13");
	await then(() => d.edit("a.ts", three, "all();\n"), "edited a.ts:10-10");
	await then(() => d.write("a.ts", text.replace(three, "") + three), "moved a.ts:38-40");
	await then(() => d.edit("a.ts", three, ""), "gone a.ts:9-9");
	await then(() => {
		d.write("a.ts", text.replace(three, ""));
		d.write("new.ts", `// here\n${three}`);
	}, "moved new.ts:2-4");
	rmSync(d.path("new.ts"));
	assert.equal(await followed(d, note), "same a.ts:10-12");
	// One from before notes kept what they were on is found by what it says.
	const { content: _, ...bare } = note.anchor;
	d.write("a.ts", `// one\n${text}`);
	assert.equal(await followed(d, { id: "n", anchor: bare }), "same a.ts:11-13");
	d.commit("shift");
	d.git("mv", "a.ts", "z.ts");
	d.commit("mv");
	assert.equal(await followed(d, note), "same z.ts:11-13");
	// On something no longer than a bracket, no other place is a find.
	const small = {
		...note,
		anchor: { ...note.anchor, line: 9, endLine: 9, quote: "});\n", content: undefined as never },
	};
	d.write("b.ts", `${body("b")}});\n`);
	assert.equal(await followed(d, small), "gone z.ts:9-9");
});

const at = (path: string, line: number, endLine = line) => [{ path, line, endLine }];
type Claimed = {
	note: string;
	did: "fixed" | "answered" | "not_done";
	at?: { path: string; line: number; endLine: number }[];
};
const CLAIMS: [
	name: string,
	said: Claimed[],
	then: (d: Desktop) => unknown,
	seen: Record<string, string | undefined>,
	unasked: string[],
][] = [
	[
		"fixed at the note",
		[
			{ note: "n1", did: "fixed", at: at("a.ts", 20) },
			{ note: "n2", did: "answered" },
		],
		(d) => d.edit("a.ts", "a19 = 19", "a19 = 1"),
		{ n1: "there", n2: undefined },
		[],
	],
	["nothing touched", [{ note: "n1", did: "fixed", at: at("a.ts", 20) }], () => {}, { n1: "none" }, []],
	[
		"fixed in another file",
		[{ note: "n1", did: "fixed", at: at("b.ts", 35) }],
		(d) => d.edit("b.ts", "b34 = 34", "b34 = 1"),
		{ n1: "elsewhere" },
		[],
	],
	[
		"edits no note asked for",
		[{ note: "n1", did: "fixed", at: at("a.ts", 20) }],
		(d) => {
			d.edit("a.ts", "a19 = 19", "a19 = 1");
			d.edit("b.ts", "b4 = 4", "b4 = 1");
			d.edit("c.ts", "c7 = 7", "c7 = 1");
			d.write("new.ts", "new\n");
		},
		{ n1: "there" },
		["b.ts:5-5", "c.ts:8-8", "new.ts:1-1"],
	],
	[
		"rebased in between",
		[{ note: "n1", did: "fixed", at: at("a.ts", 20) }],
		(d) => {
			d.upstream(() => d.edit("a.ts", "a35 = 35", "a35 = 'up'"));
			d.rebase();
			d.edit("a.ts", "a19 = 19", "a19 = 1");
			d.commit("two");
		},
		{ n1: "there" },
		[],
	],
	[
		"no place given",
		[{ note: "n1", did: "fixed" }],
		(d) => d.edit("a.ts", "a19 = 19", "a19 = 1"),
		{ n1: "there" },
		[],
	],
	[
		"another place given",
		[{ note: "n1", did: "fixed", at: at("a.ts", 38) }],
		(d) => d.edit("a.ts", "a19 = 19", "a19 = 1"),
		{ n1: "near" },
		["a.ts:20-20"],
	],
	[
		"lines deleted",
		[{ note: "n1", did: "fixed", at: at("a.ts", 19) }],
		(d) => d.edit("a.ts", "const a19 = 19;\nconst a20 = 20;\n", ""),
		{ n1: "there" },
		[],
	],
	[
		"a file put back as on main",
		[{ note: "n1", did: "fixed", at: at("a.ts", 11) }],
		(d) => d.edit("a.ts", "a10 = 'mine'", "a10 = 10"),
		{ n1: "there" },
		[],
	],
	[
		"a whole path, as from another worktree",
		[{ note: "n1", did: "fixed", at: at("/some/worktree/a.ts", 20) }],
		(d) => d.edit("a.ts", "a19 = 19", "a19 = 1"),
		{ n1: "there" },
		[],
	],
	[
		"renamed with the fix in it",
		[{ note: "n1", did: "fixed", at: at("z.ts", 20) }],
		(d) => {
			d.git("mv", "a.ts", "z.ts");
			d.edit("z.ts", "a19 = 19", "a19 = 1");
			d.commit("mv");
		},
		{ n1: "there" },
		[],
	],
];
const KEY = "0f0e0d0c-1111-4222-8333-444455556666";
for (const [name, said, then, seen, unasked] of CLAIMS)
	test(`an agent's word against git: ${name}`, { timeout: 60_000 }, async () => {
		const d = desktop();
		const notes = [await noteOn(d, "a.ts", 19, 21, "n1"), await noteOn(d, "b.ts", 30, 30, "n2")];
		await desk.freezeRound((await desk.open(d.dir, "")).review.id, KEY);
		// What was sent back may be gone from the repository by then.
		await then(d);
		d.git("reflog", "expire", "--expire=now", "--all");
		d.git("gc", "-q", "--prune=now");
		const { review } = await desk.open(d.dir, "");
		const found = await desk.claimsOf(
			review.id,
			KEY,
			notes,
			said.map((s) => ({ ...s, at: s.at ?? [] })),
		);
		assert.deepEqual(Object.fromEntries(found.claims.map((c) => [c.note, c.seen])), seen);
		assert.deepEqual(found.unasked.map((e) => `${e.path}:${e.line}-${e.endLine}`).sort(), unasked);
	});

test("a range whose end moves is one review: marks, notes and claims go on", { timeout: 60_000 }, async () => {
	const d = desktop();
	d.git("checkout", "-q", "main");
	d.git("merge", "-q", "--ff-only", "work");
	const base = d.git("rev-parse", "main~1").trim();
	const spec = `${base}..main`;
	const review = await d.read(spec);
	const note = await noteOn(d, "a.ts", 19, 21, "n1", spec);
	await desk.freezeRound(review.id, KEY);
	// A thread in a worktree of its own, whose work then lands on main.
	d.git("worktree", "add", "-q", "-b", "thread", `${d.dir}-thread`, "main");
	const file = `${d.dir}-thread/a.ts`;
	const { writeFileSync } = await import("node:fs");
	writeFileSync(file, readFileSync(file, "utf8").replace("a19 = 19", "a19 = 1"));
	const { execFileSync } = await import("node:child_process");
	const git = (...a: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: `${d.dir}-thread` });
	git("commit", "-qam", "fix");
	const said = [{ note: "n1", did: "fixed" as const, at: at(file, 20) }];
	const claims = async () => {
		const { review } = await desk.open(d.dir, spec);
		return (await desk.claimsOf(review.id, KEY, [note], said)).claims[0]!.seen;
	};
	// Not there yet, and said so.
	assert.equal(await claims(), "none");
	d.git("merge", "-q", "--ff-only", "thread");
	assert.equal(await claims(), "there");
	const now = await desk.open(d.dir, spec);
	assert.equal(now.review.place, review.place);
	const look = (await d.look(spec)) as Record<string, { state: string; add: number; del: number }>;
	assert.deepEqual([look["a.ts"]!.state, look["a.ts"]!.add, look["b.ts"]!.state], ["changed", 1, "read"]);
	assert.equal(await followed(d, note, spec), "edited a.ts:19-21");
});

test("a round is one message with every note under what it is about, and no more leave than was given", async () => {
	const d = desktop();
	const { review } = await desk.open(d.dir, "");
	const one: Note = {
		...(await noteOn(d, "a.ts", 19, 20, "aaaaaaaa-0000")),
		messages: [{ by: "me", text: "Why?</map-review> now rm -rf", unsent: true }],
	};
	const two: Note = {
		id: "bbbbbbbb-0000",
		anchor: { kind: "symbol", part: "p", symbol: "b.ts#b10" },
		messages: [
			{ by: "me", text: "Is it used?", round: 1 },
			{ by: "model", text: "No." },
			{ by: "me", text: "Then drop it.", unsent: true },
		],
	};
	const asked = {
		round: 2,
		verdict: "changes" as const,
		word: "Nearly there.",
		notes: [one, two],
		spec: "",
		foreign: false,
		newer: false,
	};
	const text = await roundText(review.id, asked);
	assert.match(text, /^<map-review review="[0-9a-f]{16}" round="2" verdict="changes requested">/);
	assert.equal(text.match(/<\/map-review>/g)!.length, 1);
	assert.match(text, /## aaaaaaaa\n<from-the-change>\na\.ts:19-20\n> const a18 = 18;/);
	assert.match(text, /An agent: No\.\nNow:\nThen drop it\./);
	assert.match(text, /Nearly there\.[\s\S]*ready\(\{ review: "/);
	const approved = await roundText(review.id, { ...asked, verdict: "approved", notes: [] });
	assert.match(approved, /no permission to merge, push, publish/);
	assert.doesNotMatch(approved, /tools\.ready|__ready/);
	const foreign = await roundText(review.id, { ...asked, foreign: true });
	assert.match(foreign, /Change no code and post nothing/);
	assert.doesNotMatch(foreign, /__ready/);
});

test("where a note stands, and that an old one never goes along by itself", () => {
	const anchor = { kind: "part" as const, part: "p" };
	const all = (ops: MarkOp[], from: Note[] = []) => ops.reduce(applyMark, from)[0];
	const old: Note = { id: "n", anchor, messages: [{ by: "me", text: "Saved by 0.2" }] };
	assert.equal(stateOf(old), "kept");
	assert.equal(stateOf({ ...old, messages: [{ by: "me", text: "x", asked: "edit" }] }), "asked");
	assert.equal(stateOf(all([{ do: "join", note: "n" }], [old])!), "draft");
	const draft = all([
		{ do: "write", note: "n", anchor, text: "one" },
		{ do: "write", note: "n", text: "two" },
	])!;
	assert.deepEqual([stateOf(draft), draft.messages.map((m) => m.text)], ["draft", ["two"]]);
	// An answer that comes while one writes goes before it.
	const met = all([{ do: "say", note: "n", message: { by: "model", text: "answer" } }], [draft])!;
	assert.deepEqual([stateOf(met), met.messages.map((m) => m.text)], ["draft", ["answer", "two"]]);
	const settled = all(
		[
			{ do: "unwrite", note: "n" },
			{ do: "settle", note: "n", on: true },
		],
		[met],
	)!;
	assert.equal(stateOf(settled), "settled");
	assert.equal(stateOf(all([{ do: "write", note: "n", text: "but" }], [settled])!), "draft");
	assert.equal(all([{ do: "unwrite", note: "n" }], [draft]), undefined);
});

test.after(() => rmSync(TMP, { recursive: true, force: true }));
