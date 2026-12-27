// A project's own icon as it is kept and read back, and what stands in a row for it. Pure.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { IconMark } from "../contract.ts";
import { COLORS, COLUMNS, GLYPHS, GRID, gridStep, lookOf, readIcon, SWATCH, squaresOf, writeIcon } from "../glyphs.ts";

const present = (marks: Record<string, unknown>) => ({ kind: "present", marks }) as const;

it("keeps a choice as one short text and reads it back", () => {
	// What the mark takes: a text of at most this many characters.
	const { maxLength } = IconMark.schema as { readonly maxLength?: number };
	assert.equal(maxLength, 64);
	for (const glyph of GLYPHS) {
		for (const color of COLORS) {
			const kept = writeIcon({ glyph, color });
			assert.equal(kept, `${glyph}:${color}`);
			assert.deepEqual(readIcon(kept), { glyph, color });
			assert.ok(kept.length <= maxLength, kept);
		}
	}
});

it("keeps the folder as the mark's fallback, which stores nothing", () => {
	assert.equal(writeIcon(undefined), "");
	assert.equal(writeIcon(undefined), IconMark.fallback);
	assert.equal(readIcon(""), undefined);
	assert.equal(IconMark.name, "ronsanzone.projects.icon");
});

it("reads what a newer version kept without an error: an unknown glyph is the folder, an unknown colour the first", () => {
	assert.equal(readIcon("dragon:coral"), undefined);
	assert.equal(readIcon("dragon"), undefined);
	assert.equal(readIcon(":coral"), undefined);
	assert.deepEqual(readIcon("rocket:teal"), { glyph: "rocket", color: "accent" });
	assert.deepEqual(readIcon("rocket"), { glyph: "rocket", color: "accent" });
	assert.deepEqual(readIcon("rocket:"), { glyph: "rocket", color: "accent" });
	// More than this version writes: what it knows of it stands.
	assert.deepEqual(readIcon("rocket:coral:large"), { glyph: "rocket", color: "coral" });
	// A glyph's name is its own, nothing every object has.
	for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"])
		assert.equal(readIcon(name), undefined);
	// Another kind of value under the mark's name is no icon.
	for (const other of [undefined, null, true, 3, {}, ["rocket"]]) assert.equal(readIcon(other), undefined);
});

it("draws every glyph on the one grid, each its own picture, shaded only in its first ink", () => {
	assert.equal(GLYPHS.length, 32);
	assert.equal(new Set(GLYPHS).size, GLYPHS.length);
	assert.equal(COLORS[0], "accent");
	const pictures = new Set<string>();
	for (const glyph of GLYPHS) {
		const squares = squaresOf(glyph);
		// Enough of it to be told at the rail's size, and never the whole box.
		assert.ok(squares.length >= 14 && squares.length < GRID * GRID, `${glyph}: ${squares.length} squares`);
		for (const { x, y, second, shade } of squares) {
			assert.ok(x >= 0 && x < GRID && y >= 0 && y < GRID, `${glyph} at ${x}, ${y}`);
			if (second) assert.equal(shade, undefined, `${glyph}'s highlight at ${x}, ${y}`);
		}
		// The second ink is a highlight: the first carries the picture.
		assert.ok(squares.filter(({ second }) => !second).length > squares.length / 2, glyph);
		pictures.add(squares.map(({ x, y, second }) => `${x},${y},${second}`).join(" "));
	}
	assert.equal(pictures.size, GLYPHS.length);
	assert.ok(SWATCH.every(({ second }) => !second));
});

it("shades a place of the grid the same in every glyph, a scatter of lighter and deeper squares", () => {
	// Each place's shade as the first glyph with a square there has it (`plain`: none).
	const places = new Map<string, string>();
	for (const picture of [
		...GLYPHS.map((glyph) => ({ glyph: glyph as string, squares: squaresOf(glyph) })),
		{ glyph: "the swatch", squares: SWATCH },
	]) {
		for (const { x, y, second, shade } of picture.squares) {
			if (second) continue;
			const place = `${x},${y}`;
			const seen = places.get(place);
			if (seen === undefined) places.set(place, shade ?? "plain");
			else assert.equal(shade ?? "plain", seen, `${picture.glyph} at ${place}`);
		}
	}
	// The glyphs together use the whole grid, so this is every place.
	assert.equal(places.size, GRID * GRID);
	const count = (shade: string) => [...places.values()].filter((each) => each === shade).length;
	// Most squares in the colour itself, a few a shade off either way: laid by hand, not striped.
	assert.ok(count("plain") > (GRID * GRID) / 2, `${count("plain")} plain`);
	assert.ok(count("light") >= 8 && count("deep") >= 4, `${count("light")} light, ${count("deep")} deep`);
});

it("keeps the stylesheet's rules that show the rail's one folder: closed, and open while the row's fold is", () => {
	// A project without an icon gets both folders (`glyph.tsx`); these three rules leave the one the rail showed before.
	// Without them both would show, or the wrong one: no browser runs where this must still fail.
	const sheet = readFileSync(new URL("../glyphs.module.css", import.meta.url), "utf8").replace(
		/\/\*[\s\S]*?\*\//g,
		"",
	);
	const rules = new Map(
		[...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [
			selector!.trim().replace(/\s+/g, " "),
			body!.trim().replace(/\s+/g, " "),
		]),
	);
	assert.equal(rules.get(".folderOpen"), "display: none;");
	assert.equal(rules.get('button[aria-expanded="true"] .folderOpen'), "display: block;");
	assert.equal(rules.get('button[aria-expanded="true"] .folderClosed'), "display: none;");
	// Nothing else in the sheet touches either folder.
	assert.equal([...rules.keys()].filter((selector) => /folder(Open|Closed)/.test(selector)).length, 3);
});

it("gives a project's row its glyph, and the folder as the rail draws it without one", () => {
	const name = IconMark.name;
	assert.deepEqual(lookOf(present({ [name]: "flask:violet" }), name), {
		kind: "glyph",
		icon: { glyph: "flask", color: "violet" },
	});
	// No mark, the fallback, another plugin's mark, a glyph of a newer version: the folder, open while the row is.
	for (const marks of [{}, { [name]: "" }, { "ronsanzone.bots.bot": true }, { [name]: "dragon:coral" }])
		assert.deepEqual(lookOf(present(marks), name), { kind: "folder", open: "fold" });
	// A place the person only passes through has no marks and no fold: the rail always shows it open.
	assert.deepEqual(lookOf({ kind: "inert" }, name), { kind: "folder", open: "always" });
});

it("moves through the picker's grid by rows with Up and Down, and to a row's ends with Home and End", () => {
	// 32 glyphs, eight to a row: the last row is whole.
	assert.equal(COLUMNS, 8);
	const step = (key: string, at: number, whole = false) => gridStep(key, at, GLYPHS.length, COLUMNS, whole);
	assert.equal(step("ArrowDown", 0), 8);
	assert.equal(step("ArrowDown", 11), 19);
	assert.equal(step("ArrowUp", 19), 11);
	// At an edge the focus stays: no wrap to the other end, which no picture of the grid would suggest.
	assert.equal(step("ArrowUp", 3), 3);
	assert.equal(step("ArrowDown", 27), 27);
	assert.equal(step("Home", 11), 8);
	assert.equal(step("End", 11), 15);
	assert.equal(step("Home", 8), 8);
	assert.equal(step("End", 15), 15);
	// With Ctrl, the grid's ends.
	assert.equal(step("Home", 11, true), 0);
	assert.equal(step("End", 11, true), 31);
	// Left and Right are the control's own, as every other key.
	for (const key of ["ArrowLeft", "ArrowRight", "Tab", " ", "Enter", "a"]) assert.equal(step(key, 11), undefined, key);
	// A last row that is not whole: Down stays where there is nothing below, End stops at the last one.
	assert.equal(gridStep("ArrowDown", 5, 12, 8, false), 5);
	assert.equal(gridStep("ArrowDown", 2, 12, 8, false), 10);
	assert.equal(gridStep("End", 9, 12, 8, false), 11);
});
