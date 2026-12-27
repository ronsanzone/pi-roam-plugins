// The preferences on a real server: a person's picks are theirs alone and outlive a restart; an unknown theme is refused.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { ids, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { DarkTheme } from "../preferences.ts";

// A copy without `node_modules`: Pi Roam's own plugins lie in there, and no plugin may lie inside another.
const ROOT = join(mkdtempSync(join(tmpdir(), "themes-")), "themes");
cpSync(fileURLToPath(new URL("../", import.meta.url)), ROOT, {
	recursive: true,
	filter: (path) => !["node_modules", ".git", "test"].includes(basename(path)),
});
after(() => rmSync(join(ROOT, ".."), { recursive: true }));
const person = (name: string): PiRoamPrincipal => ({ kind: "person", person: ids.person(name), name });

let server: TestServer;
beforeEach(async () => {
	server = await testServer({ plugins: [ROOT] }, context);
});
afterEach(() => server.close(context));

/** Reads (and with `pick`, first writes) `name`'s dark theme on a page of their own. */
async function darkTheme(name: string, expected: string, pick?: string): Promise<void> {
	const client = await server.client(person(name), context);
	await client.root(async (ctx) => {
		const mine = await ctx.get(MyPreferences, { key: DarkTheme.name });
		if (pick !== undefined) await mine.set({ version: DarkTheme.version, value: pick }, ctx);
		await until(mine.current, ({ value }) => value === expected, within(`${name}'s theme`, ctx));
	}, context);
}

it("keeps each person's theme, on every page of theirs and over a restart", async () => {
	await darkTheme("anna", "yuki-akari-dark");
	await darkTheme("anna", "waffle-cat", "waffle-cat");
	await darkTheme("ben", "yuki-akari-dark");
	server = await server.restart(context);
	await darkTheme("anna", "waffle-cat");
	assert.deepEqual(server.errors, []);
});

it("refuses a theme it doesn't have, and a light one as the dark one", async () => {
	await assert.rejects(darkTheme("anna", "", "no-such-theme"));
	await assert.rejects(darkTheme("anna", "", "yuki-akari-light"));
	await darkTheme("anna", "yuki-akari-dark");
});

it("puts the head script in every page", async () => {
	const page = await (await fetch(`http://127.0.0.1:${server.port}/`)).text();
	assert.match(page, /ronsanzone\.themes\.first-paint/);
});

it("lands on the default for a person whose theme is gone, with no error", async () => {
	await darkTheme("anna", "waffle-cat", "waffle-cat");
	const catalogue = join(ROOT, "themes/catalogue.ts");
	const whole = readFileSync(catalogue, "utf8");
	writeFileSync(catalogue, whole.replace("[...PAIRS, WAFFLE_CAT]", "PAIRS"));
	try {
		server = await server.restart(context);
		await darkTheme("anna", "yuki-akari-dark");
		await darkTheme("anna", "yama-budo-dark", "yama-budo-dark");
		assert.deepEqual(server.errors, []);
	} finally {
		writeFileSync(catalogue, whole);
	}
});
