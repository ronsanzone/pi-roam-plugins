// What a change reaches: who uses what changed on lines that did not, by the code alone; and what a reader's word of an
// effect has to hold.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Effect, type Finding, type Pass, shownTo } from "../src/model/findings.ts";
import { desk, desktop } from "./desktop.ts";

const { AGAIN, CHECK, STILL, TOOLS, WEIGH } = await import("../src/model/reading.ts");
const { toolsOf } = await import("../src/engine/reading.ts");
const { usesOf } = await import("../src/engine/uses.ts");

/** A branch over files that stand on main; `null` takes one away. */
async function changed(before: Record<string, string>, after: Record<string, string | null>) {
	const at = desktop();
	at.upstream(() => {
		for (const [path, text] of Object.entries(before)) at.write(path, text);
	});
	at.rebase();
	for (const [path, text] of Object.entries(after)) text === null ? at.git("rm", "-q", path) : at.write(path, text);
	at.commit("change");
	return (await desk.open(at.dir, "")).review;
}
const told = async (id: string) =>
	(await usesOf(id)).groups
		.map((g) => `${g.entry ? `${g.name}.${g.entry}` : g.name} ${g.why}: ${g.uses.map((u) => `${u.path}:${u.line}`)}`)
		.sort();

it("names who uses the entry that went, not everybody who uses the list", async () => {
	const review = await changed(
		{
			"roles.ts": 'export type Role =\n\t| "owner"\n\t| "guest"\n\t| "editor";\n',
			"page.ts":
				'import type { Role } from "./roles.ts";\nexport const may = (r: Role) => r === "owner";\nexport const look = (r: Role) => r === "guest";\n// guest, in words\n',
			"far.ts": 'export const guest = "a guest";\n',
		},
		{ "roles.ts": 'export type Role =\n\t| "owner"\n\t| "editor";\n' },
	);
	assert.deepEqual(await told(review.id), ["Role.guest entry: page.ts:3"]);
});

it("takes a name for the one a file means, and for none where nobody knows", async () => {
	const review = await changed(
		{
			"send.ts": "export function send(to: string) {\n\treturn to;\n}\nexport function gone() {\n\treturn 1;\n}\n",
			"other.ts": "export function send(to: string) {\n\treturn to;\n}\n",
			"uses.ts": 'import { send } from "./send.ts";\nexport const a = () => send("x");\n',
			"stranger.ts":
				'import { send } from "./other.ts";\nexport const b = () => send("x");\nexport const c = (x: { gone(): 1 }) => x.gone();\n',
			"send.test.ts": 'import { send } from "./send.ts";\nsend("y");\n',
			"moved.ts": "function helper() {\n\treturn 1;\n}\nexport const d = () => helper();\n",
		},
		{
			"send.ts": "export function send(to: string, at: number) {\n\treturn to + at;\n}\n",
			"helper.ts": "export function help() {\n\treturn 2;\n}\n",
			"moved.ts": 'import { help as helper } from "./helper.ts";\nexport const d = () => helper();\n',
		},
	);
	const all = await told(review.id);
	assert.ok(all.includes("send contract: uses.ts:2,send.test.ts:2"), all.join("\n"));
	assert.ok(!all.some((l) => l.includes("stranger")), "another of that name, and a method of whom nobody knows");
	assert.ok(!all.some((l) => l.startsWith("helper gone")), "it only moved");
});

it("keeps an effect only with a changed line that causes it, and a doubt that is named", async () => {
	const { dir } = desktop();
	const { review } = await desk.open(dir, "");
	const at = (line: number, quote: string) => ({ file: "a.ts", line, side: "new", quote });
	const effect = async (more: object) =>
		(
			await toolsOf(review.id, [
				{
					name: "effect",
					args: {
						...{ title: "t", who: "customer", when: "w", before: "b", after: "a", sure: "proven", rests: "" },
						...{ cause: [at(11, "a10 = 'mine'")], path: [at(3, "a2 = 2")] },
						...more,
					} as never,
				},
			])
		)[0]!;
	const kept = (await effect({})).effect as Effect;
	assert.deepEqual([kept.causes, kept.places.map((p) => p.line)], [1, [11, 3]]);
	assert.match((await effect({ cause: [at(3, "a2 = 2")] })).text, /no cause is a changed line/);
	assert.match((await effect({ path: [at(3, "not there")] })).text, /not in the file/);
	assert.match((await effect({ sure: "likely" })).text, /what it rests on/);
	assert.match((await effect({ who: "everybody" })).text, /one of customer/);
});

it("does not call a change read where nobody who was to read it could", () => {
	const reader = (role: string, state: string) => ({ id: role, role, state }) as never;
	const pass = (readers: never[], state = "done") =>
		({ state, read: ["a"], wide: ["a"], readers }) as unknown as Pass & { findings: Finding[] };
	const lost = pass([reader("find", "done"), reader("reach", "failed")]);
	assert.deepEqual(shownTo(lost, "effects").files, []);
	assert.deepEqual(shownTo(lost, "faults"), { files: ["a"], through: true });
	assert.equal(shownTo(pass([reader("reach", "stopped")], "stopped"), "effects").through, false);
});

it("lets a reader say each verdict it is asked for", () => {
	const { verdict } = (TOOLS.find((t) => t.name === "verdict")!.parameters as never as Record<string, never>)
		.properties as Record<string, { enum: string[] }>;
	for (const task of [CHECK, AGAIN, WEIGH, STILL]) {
		const asked = [...task.matchAll(/^- (\w+): /gm)].map(([, word]) => word!);
		assert.ok(asked.length >= 3);
		assert.deepEqual(
			asked.filter((word) => !verdict!.enum.includes(word)),
			[],
		);
	}
});
