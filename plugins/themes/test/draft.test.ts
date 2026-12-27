// Theme drafts on a real server: who may do what, what a draft refuses, and a real agent's tools reading a comment,
// changing the draft and answering.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	checkValue,
	BACKGROUND_CONTEXT as context,
	sessionOf,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type KindServer,
	kindServer,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type Draft, DraftKind } from "../contract.ts";
import { Family, familyFrom } from "../family.ts";
import { themesPlugin } from "../plugin.ts";
import facet from "../server.ts";
import { themeOf } from "../themes/catalogue.ts";

const SOURCE = fileURLToPath(new URL("../", import.meta.url));
// A copy without `node_modules`: Pi Roam's own plugins lie in there, and no plugin may lie inside another.
const ROOT = join(mkdtempSync(join(tmpdir(), "drafts-")), "themes");
cpSync(SOURCE, ROOT, { recursive: true, filter: (path) => !["node_modules", "test"].includes(basename(path)) });
after(() => rmSync(join(ROOT, ".."), { recursive: true }));

let k: KindServer<typeof DraftKind> | undefined;
let t: TestServer | undefined;
afterEach(async () => {
	await k?.close();
	await t?.close(context);
	k = undefined;
	t = undefined;
});

for (const [role, discuss, edit] of [
	["viewer", false, false],
	["participant", true, false],
	["editor", true, true],
] as const) {
	it(`lets a ${role} ${edit ? "change" : discuss ? "comment on" : "only see"} a draft`, async () => {
		k = await kindServer({ name: themesPlugin.name, root: SOURCE, server: facet }, DraftKind, context);
		const ann = await k.person("Ann");
		const draft = await k.thingIn(k.pi);
		await k.role(k.pi, draft, { kind: "person", person: ann.person }, role);
		await k.holding(ann, k.pi, draft, async (ref) => {
			assert.ok(ref.draft !== undefined);
			assert.equal(ref.comment !== undefined && ref.answer !== undefined, discuss);
			assert.equal(ref.setColor !== undefined && ref.setSide !== undefined, edit);
		});
	});
}

it("fills, changes and empties a side, and refuses what doesn't fit", async () => {
	k = await kindServer({ name: themesPlugin.name, root: SOURCE, server: facet }, DraftKind, context);
	const ann = await k.person("Ann");
	const draft = await k.thingIn(k.pi);
	await k.role(k.pi, draft, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, draft, async (ref, ctx) => {
		const edit = withTicks(ref, "edit")!;
		const now = (is: (draft: Draft) => boolean) => until(edit.draft, is, within("the draft", ctx));
		await assert.rejects(edit.setColor({ side: "dark", color: "accent", value: "#112233" }, ctx), /side is empty/);
		await assert.rejects(
			edit.setSide({ side: "light", theme: themeOf("waffle-cat") }, ctx),
			/can't be the light side/,
		);
		await edit.setSide({ side: "dark", theme: themeOf("waffle-cat") }, ctx);
		await edit.setColor({ side: "dark", color: "ansi4", value: "#112233" }, ctx);
		assert.equal((await now(({ dark }) => dark?.ansi.split(" ")[4] === "#112233")).light, null);
		await edit.comment({ about: null, text: "Warmer." }, ctx);
		const { comments } = await now((draft) => draft.comments.length === 1);
		assert.deepEqual([comments[0]!.by, comments[0]!.text], [{ name: "Ann", agent: false }, "Warmer."]);
		await assert.rejects(edit.answer({ comment: "nope", text: "?" }, ctx), /no such comment/);
		await edit.resolve({ comment: comments[0]!.id, resolved: true }, ctx);
		await edit.setSide({ side: "dark", theme: null }, ctx);
		const left = await now(({ dark }) => dark === null);
		assert.equal(left.comments[0]!.resolved, true);
	});
});

it("reads a draft 0.4.0 kept, its changes still to go back to", () => {
	const theme = themeOf("waffle-cat");
	const draft = { light: null, dark: theme, from: "waffle-cat", comments: [] };
	const change = {
		id: "a",
		kind: "side",
		side: "dark",
		color: null,
		by: { name: "Ann", agent: false },
		at: 1,
	} as const;
	const kept = familyFrom({ draft, past: [{ change, light: null, dark: theme }] });
	assert.deepEqual(kept, { draft, past: [{ change, request: null, light: null, dark: theme }] });
	assert.equal(checkValue(Family, kept), undefined);
});

it("remembers whole-draft changes and goes back to before one, without losing the later", async () => {
	k = await kindServer({ name: themesPlugin.name, root: SOURCE, server: facet }, DraftKind, context);
	const ann = await k.person("Ann");
	const draft = await k.thingIn(k.pi);
	await k.role(k.pi, draft, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, draft, async (ref, ctx) => {
		const edit = withTicks(ref, "edit")!;
		const kinds = async (count: number) =>
			(await until(edit.changes, (now) => now.length === count, within("the changes", ctx))).map(({ kind }) => kind);
		await edit.setSide({ side: "dark", theme: themeOf("waffle-cat") }, ctx);
		// One colour on its way to where it rests is one change; the colour it has already is none.
		for (const value of ["#111111", "#222222", "#222222"])
			await edit.setColor({ side: "dark", color: "accent", value }, ctx);
		await edit.setSide({ side: "dark", theme: themeOf("yuki-akari-dark") }, ctx);
		assert.deepEqual(await kinds(3), ["side", "color", "side"]);
		await edit.goBack({ change: edit.changes.value[0]!.id }, ctx);
		assert.deepEqual(await kinds(4), ["back", "side", "color", "side"]);
		await until(edit.draft, ({ dark }) => dark?.roles.accent === "#222222", within("before the overwriting", ctx));
		await edit.goBack({ change: edit.changes.value[0]!.id }, ctx);
		await until(edit.draft, ({ dark }) => dark?.id === "yuki-akari-dark", within("the undo undone", ctx));
		await assert.rejects(edit.goBack({ change: "nope" }, ctx), /remembers no such change/);
	});
});

it("lets an agent read a comment, change the draft and answer, each request one change to go back to before", async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const server = t;
	const owner = await machineOwner(server, context);
	const by = { kind: "person", person: owner.person } as const;
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const light = { ...themeOf("yuki-akari-light"), id: "waffle-cat-light", name: "Waffle Cat, light" };
	const code = `const d = "ronsanzone__themes__draft__";
		const [{ thing: draft }] = await tools.pi__things__workspace__things({ kind: "ronsanzone__themes__draft" });
		const { draft: now, changed } = await tools[d + "read"]({ draft });
		const [{ id, about }] = now.comments;
		if (!changed.dark.some((c) => c.color === "accent" && c.to === "#e79a4b" && /pressed row/.test(c.why))) throw new Error("no reason");
		await tools[d + "set_color"]({ draft, side: about.side, color: about.color, value: "#6fb7c9" });
		await tools[d + "set_side"]({ draft, side: "light", theme: ${JSON.stringify(light)} });
		await tools[d + "answer"]({ draft, comment: id, text: "Teal now." });`;
	const more = `const [{ thing: draft }] = await tools.pi__things__workspace__things({ kind: "ronsanzone__themes__draft" });
		const d = "ronsanzone__themes__draft__"; const { draft: now } = await tools[d + "read"]({ draft });
		await tools[d + "set_color"]({ draft, side: "dark", color: "danger", value: now.dark.roles.danger === "#aa0000" ? "#bb0000" : "#aa0000" });
		await tools[d + "answer"]({ draft, comment: now.comments[0].id, text: "And redder." });`;
	const provider = await testModelProvider(
		server,
		{
			workspace: pi,
			by: owner,
			script: [
				callAnswer("codemode", { code }),
				callAnswer("codemode", { code: more }),
				"Done.",
				callAnswer("codemode", { code: more }),
				"Done.",
			],
		},
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: "Themes", input: { model }, by },
			ctx,
		);
		const { thing } = await makeThing(
			things,
			DraftKind,
			{ workspace, name: "Waffle Cat", input: { from: "waffle-cat" }, by },
			ctx,
		);
		const client = await server.client(owner, context);
		await client.root(async (mine) => {
			const draft = withTicks(await mine.get(DraftKind.contract, { workspace, thing }), "edit")!;
			await draft.comment({ about: { side: "dark", color: "accent" }, text: "Cooler links." }, mine);
			const session = sessionOf(workspace);
			const main = await mine.get(AgentConversation, { session, conversation: ROOT_MAIN });
			const ask = (text: string) =>
				withTicks(main, "send")!.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, mine);
			await ask("Look at my comment.");
			const {
				dark,
				light: filled,
				comments,
			} = await until(
				draft.draft,
				(now) => now.comments[0]?.answers.length === 2,
				within("the agent's answer", mine),
			);
			assert.equal(dark?.roles.accent, "#6fb7c9");
			assert.deepEqual(filled, light);
			const [answer] = comments[0]!.answers;
			assert.deepEqual([answer!.by.agent, answer!.text], [true, "Teal now."]);
			// Three changes by two calls, for one request; the next request is a change of its own.
			assert.deepEqual(
				draft.changes.value.map(({ kind, color }) => [kind, color]),
				[["several", null]],
			);
			await ask("Redder still.");
			await until(draft.draft, (now) => now.comments[0]?.answers.length === 3, within("the second answer", mine));
			const [second, first] = await until(draft.changes, (now) => now.length === 2, within("its change", mine));
			assert.deepEqual([second!.kind, second!.color], ["color", "danger"]);
			await draft.goBack({ change: second!.id }, mine);
			await until(draft.draft, (now) => now.dark?.roles.danger === "#aa0000", within("the first request's", mine));
			await draft.goBack({ change: first!.id }, mine);
			await until(
				draft.draft,
				(now) => now.light === null && now.dark?.roles.accent === "#c87d2a",
				within("before any request", mine),
			);
		}, context);
	}, context);
});
