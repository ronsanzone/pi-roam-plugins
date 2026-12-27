// A project's own icon as it is kept and read back, and what stands in a row for it. Pure.
import assert from "node:assert/strict";
import { it } from "node:test";
import { IconMark } from "../contract.ts";
import { COLORS, GLYPHS, GRID, lookOf, readIcon, SWATCH, squaresOf, writeIcon } from "../glyphs.ts";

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
		// A shade is a place's, whatever the glyph: the same square is shaded the same in every one.
		assert.deepEqual(squares, squaresOf(glyph));
	}
	assert.equal(pictures.size, GLYPHS.length);
	assert.ok(SWATCH.every(({ second }) => !second));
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
