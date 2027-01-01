// What to read first and next: the reasons the code gives, and the one order that the list, the foot and the tour share.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ReadState } from "../src/model/seen.ts";
import type { FileChange, Part } from "../src/model/types.ts";
import { nextOn, wayOf } from "../src/model/way.ts";
import { desk, desktop } from "./desktop.ts";

const file = (path: string, lines = 10, more: Partial<FileChange> = {}) =>
	({ path, add: lines, del: 0, test: false, hunks: [], hash: path, change: "modified", ...more }) as FileChange;
const FILES = [
	file("src/a.ts", 50),
	file("src/b.ts", 20),
	file("src/c.ts", 400),
	file("lib/a.ts", 5),
	file("bun.lock", 900, { noise: "lockfile" }),
];
const part = (id: string, files: string[], watch?: string) => ({ id, name: id, files, watch }) as unknown as Part;
const PARTS = [part("Lib", ["lib/a.ts", "bun.lock"]), part("Src", ["src/a.ts", "src/b.ts", "src/c.ts"])];
const way = (given: Partial<Parameters<typeof wayOf>[0]> = {}) =>
	wayOf({
		...{ files: FILES, parts: PARTS, care: [], tour: undefined, said: [] },
		states: new Map(FILES.map((f) => [f.path, "unread"])),
		...given,
	});
const told = (stops: ReturnType<typeof way>) => stops.map((s) => `${s.kind} ${s.name}: ${s.files}`);

it("has every file once: what was kept first, then the tour as it goes, and what is left by part", () => {
	const care = [{ files: ["src/b.ts"], why: ["Deletes things: `drop`"] }];
	assert.deepEqual(told(way({ care })), ["first b.ts: src/b.ts", "rest Src: src/a.ts,src/c.ts", "rest Lib: lib/a.ts"]);
	const tour = [
		{ title: "One", files: ["src/a.ts"] },
		{ title: "Two", files: ["src/b.ts", "src/a.ts", "gone.ts"] },
		{ title: "Three", files: ["src/a.ts"] },
	];
	const toured = way({ care, tour });
	assert.deepEqual(told(toured), [
		"first src/a.ts: src/a.ts",
		"first b.ts: src/b.ts",
		"rest Src: src/c.ts",
		"rest Lib: lib/a.ts",
	]);
	assert.deepEqual(toured[0]!.why, ["The tour, 1: One", "The tour, 3: Three"]);
	const said = [{ path: "src/b.ts", says: "You kept: It drops too much" }];
	assert.deepEqual(told(way({ care, tour, said })).slice(0, 2), ["first b.ts: src/b.ts", "first src/a.ts: src/a.ts"]);
});

it("goes on to what is not read, and to what is new before anything else", () => {
	const states = new Map<string, ReadState>(FILES.map((f) => [f.path, "unread"]));
	const care = ["src/a.ts", "src/b.ts"].map((f) => ({ files: [f], why: ["x"] }));
	const name = (from?: string) =>
		nextOn(way({ care, states }), states, from === undefined ? undefined : { id: from, files: [from] })?.name;
	assert.equal(name(), "src/a.ts");
	assert.equal(name("src/a.ts"), "b.ts", "passed over, it is not the next again");
	assert.equal(name("src/b.ts"), "Src");
	for (const path of ["src/b.ts", "src/c.ts", "lib/a.ts"]) states.set(path, "read");
	assert.equal(name("src/b.ts"), "src/a.ts", "and from the start again");
	states.set("src/c.ts", "changed");
	assert.equal(name("src/a.ts"), "New since you read it");
	assert.equal(way({ care, states })[0]!.kind, "news");
	states.set("src/c.ts", "unread");
	const part = { files: PARTS[1]!.files };
	assert.equal(nextOn(way({ care, states }), states, part), undefined, "what is open under another name");
	for (const { path } of FILES) states.set(path, "read");
	assert.equal(name(), undefined);
});

it("gives a reason only with the code it is about", async () => {
	const at = desktop();
	at.write("store.ts", "export async function prune(tx: Tx) {\n\tawait tx.rows.deleteAll();\n}\n");
	at.write("say.ts", "// await tx.rows.deleteAll() is for another day, as is the password\nexport const say = 1;\n");
	at.write("docs.md", "await tx.rows.deleteAll()\n");
	at.commit("more");
	const { care } = await desk.open(at.dir, "");
	assert.deepEqual(care, [{ files: ["store.ts"], why: ["Deletes things: `prune`"] }]);
});
