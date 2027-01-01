// A document as blocks: their lines, what differs, words found again, and nothing in it that runs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Lines } from "../src/engine/follow.ts";
import { blocksOf, type Diff, diffBlocks, htmlOf, leaves, locate, plainOf } from "../src/model/blocks.ts";
import { desk, desktop } from "./desktop.ts";

const { roundText } = await import("../src/engine/round.ts");
const html = (diffs: Diff[]) => diffs.map((d) => htmlOf(d, new Map())).join("\n");
const between = (old: string, now: string) => diffBlocks(blocksOf(old)!, blocksOf(now)!);

test("every block of this repository's documents knows its lines", () => {
	const root = fileURLToPath(new URL("../../../", import.meta.url));
	const files = execFileSync("git", ["ls-files", "*.md"], { cwd: root, encoding: "utf8" }).trim().split("\n");
	assert.ok(files.length > 30);
	for (const file of files) {
		const text = readFileSync(`${root}/${file}`, "utf8");
		const lines = text.split("\n");
		const blocks = blocksOf(text);
		assert.ok(blocks, file);
		for (const leaf of leaves(blocks)) {
			const source = lines.slice(leaf.line - 1, leaf.endLine).join("\n");
			for (const word of plainOf(leaf).match(/[A-Za-z]{4,}/g) ?? [])
				assert.ok(source.includes(word), `${file}:${leaf.line}-${leaf.endLine} has ${word}`);
		}
		assert.ok(diffBlocks(blocks, blocks).every((d) => d.state === "same"));
	}
});

test("lines hold in front matter, nested lists, tables, code and Windows' line ends", () => {
	const text =
		"---\ntitle: x\n---\n\n# One\n\n- a\n- b\n\n  more of b\n  - c\n  - [x] d\n\n| h | i |\n|---|:-:|\n| j | k |\n\n```ts\nl();\nm();\n```\n\n> n\n> o\n\n    p\n\n[q]: http://x\n";
	const of = (source: string) =>
		leaves(blocksOf(source)!).map(
			(b) => `${b.line}${b.endLine > b.line ? `-${b.endLine}` : ""} ${plainOf(b).replace(/\n/g, "/")}`,
		);
	const want = [
		...["1 ---", "2 title: x", "3 ---", "5 One", "7 a", "8 b", "10 more of b", "11 c", "12 d", "14 h/i", "16 j/k"],
		...["19 l();", "20 m();", "23-24 n/o", "26 p", "28 [q]: http://x"],
	];
	assert.deepEqual(of(text), want);
	assert.deepEqual(of(text.replace(/\n/g, "\r\n")), want);
	assert.equal(blocksOf("a\rb"), undefined);
});

test("nothing in a document becomes an element that runs, loads or leads anywhere", () => {
	const hostile = [
		'<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<iframe src="https://evil.example"></iframe>',
		'text <b onclick="x()">b</b> <svg/onload=x()> ![pic" onerror="x()](https://evil.example/p.png "t")',
		'[go](javascript:alert(1)) [q](https://evil.example/"onmouseover="x()) <https://evil.example/a> https://evil.example/b',
		"&lt;script&gt;alert(2)&lt;/script&gt; `<i>` <style>*{}</style>",
		'| <img src=y> | "x" |\n|---|---|\n| <a href="https://evil.example">z</a> | 1 |',
		'```"><script>\n</pre><script>x()</script>\n```',
		"- [x] <input onfocus=x() autofocus>\n\n[r]: https://evil.example/r\n[see][r]",
	].join("\n\n");
	for (const page of [
		html(between("", hostile)),
		html(between(hostile, "a\n")),
		html(between(hostile, hostile.replace(/evil/g, "other"))),
	]) {
		const tags = [...page.matchAll(/<\/?([a-z0-9]+)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*>/gi)];
		// All that looks like a tag is one of ours, and no more than that.
		assert.equal(page.replace(/<\/?([a-z0-9]+)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*>/gi, "").match(/[<>]/), null);
		for (const [, name, rest] of tags) {
			assert.match(
				name!,
				/^(h[1-6]|p|hr|span|pre|blockquote|ul|ol|li|div|table|tr|td|th|strong|em|s|a|code|del|ins|small|mark)$/,
			);
			for (const [, attribute] of rest!.matchAll(/\s([a-z-]+)/g))
				assert.match(
					attribute!,
					/^(data-(s|l|d|leaf|to|task|align|note)|class|start|tabindex|role|hidden|raw|picture|wide)$/,
				);
		}
	}
});

test("what changed is marked by the word, item, row and line, and what one can't read is said", () => {
	const marks = (old: string, now: string) =>
		html(between(old, now))
			.replace(/ data-(s|leaf|l|to)(="[^"]*")?| tabindex="0"| role="link"/g, "")
			.replace(/\n/g, "");
	assert.equal(
		marks("The run waits one second here.\n\nSame.\n", "The run waits ten seconds here.\n\nSame.\n"),
		'<p data-d="changed">The run waits <del>one second</del><ins>ten seconds</ins> here.</p><p>Same.</p>',
	);
	assert.equal(
		marks("- a b c\n- d e f\n", "- a b c\n- new thing\n- d e f\n"),
		'<ul><li><p>a b c</p></li><li data-d="added"><p>new thing</p></li><li><p>d e f</p></li></ul>',
	);
	assert.match(
		marks("|a|b|\n|-|-|\n|key one|2|\n", "|a|b|\n|-|-|\n|key one|3|\n"),
		/<tr data-d="changed"><td>key one<\/td><td><del>2<\/del><ins>3<\/ins><\/td><\/tr>/,
	);
	assert.match(
		marks("```\na()\nb()\n```\n", "```\na()\nc()\n```\n"),
		/<span>a\(\)<\/span><span data-d="added">c\(\)<\/span><span data-d="removed">b\(\)|<span data-d="removed">b\(\)<\/span><span data-d="added">c\(\)/,
	);
	assert.match(
		marks("Gone away entirely.\n\nStays.\n", "Stays.\n"),
		/<p data-d="removed">Gone away entirely\.<\/p><p>Stays/,
	);
	assert.match(
		marks("See [the docs](https://a.example) now.\n", "See [the docs](https://b.example) now.\n"),
		/Leads elsewhere now/,
	);
	// The words stay, and a line far below leads them elsewhere.
	assert.match(
		marks("See [the docs][d] now.\n\n[d]: https://a.example\n", "See [the docs][d] now.\n\n[d]: https://b.example\n"),
		/<p data-d="changed">.*Leads elsewhere now/,
	);
	assert.match(marks("so **bold** it is\n", "so bold it is\n"), /Written another way/);
});

test("chosen words are found across items and breaks, the right one of several", () => {
	const blocks = blocksOf("One two two\nthree **two**.\n\n- two a\n- b\n")!;
	const at = (words: string, nth = 0, line = 1, endLine = 9) =>
		[...(locate(blocks, { line, endLine, words, nth }) ?? [])].map(
			([b, [x, y]]) => `${b.line}:${plainOf(b).slice(x, y)}`,
		);
	assert.deepEqual(at("two three two"), ["1:two\nthree two"]);
	assert.deepEqual(at("two", 3), ["4:two"]);
	assert.deepEqual(at("two a\nb"), ["4:two a", "5:b"]);
	assert.deepEqual(at("four"), []);
});

test("a note on words goes with them, and says so when its sentence was rewritten", { timeout: 60_000 }, async () => {
	const d = desktop();
	const before = "# Runs\n\nA run is stopped after a minute. It is **not** run again by itself.\n\nLast.\n";
	d.write("doc.md", before);
	d.commit("doc");
	const { review } = await desk.open(d.dir, "");
	await desk.holdFiles(review.id, ["doc.md"]);
	const anchor: Lines = {
		...{ kind: "lines", part: "p", path: "doc.md", side: "new", line: 3, endLine: 3 },
		...{ quote: `${before.split("\n")[2]}\n`, content: review.facts.files.find((f) => f.path === "doc.md")!.now! },
		words: "It is not run again by itself",
	};
	const then = async (text: string) => {
		d.write("doc.md", text);
		const now = (await desk.open(d.dir, "")).review;
		const at = (await desk.followed(now.id, [{ id: "n", anchor }])).n!;
		return { at: `${at.state} ${at.line}${at.rewritten ? " rewritten" : ""}`, id: now.id };
	};
	assert.equal((await then(before)).at, "same 3");
	// Another sentence of the same line.
	assert.equal((await then(before.replace("a minute", "an hour"))).at, "same 3");
	assert.equal((await then(before.replace("# Runs\n", "# Runs\n\nFirst.\n"))).at, "same 5");
	assert.equal(
		(await then("# Runs\n\nLast.\n\nAll else is new, and more. It is not run again by itself, ever.\n")).at,
		"moved 5",
	);
	const { at, id } = await then(
		before.replace("It is **not** run again by itself", "Nothing starts it a second time"),
	);
	assert.equal(at, "edited 3 rewritten");
	const text = await roundText(id, {
		...{ round: 1, verdict: "changes", word: "", spec: "", foreign: false, newer: false },
		notes: [{ id: "n", anchor, messages: [{ by: "me", text: "Why?", unsent: true }] }],
	});
	assert.match(text, /doc\.md:3, edited since it was written/);
	assert.match(text, /In the rendered text, since rewritten: "It is not run again by itself"/);
});
