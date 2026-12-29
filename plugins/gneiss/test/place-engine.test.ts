import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { engineAt } from "../place-engine.ts";

it("puts the engine there whole for all who ask at once, and clears those a day old", async () => {
	const folder = await mkdtemp(join(tmpdir(), "gneiss-engine-"));
	const env = new NodeExecutionEnv({ cwd: folder });
	for (const name of ["engine-old.mjs", "engine-other.mjs", "notes.txt"]) await writeFile(join(folder, name), name);
	const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60_000);
	for (const name of ["engine-old.mjs", "notes.txt"]) await utimes(join(folder, name), longAgo, longAgo);
	const bytes = new Uint8Array(8_000_000).fill(65);
	const path = join(folder, "engine-new.mjs");
	const sizes = await Promise.all(
		Array.from({ length: 6 }, async () => {
			await engineAt(env, "m", path, Promise.resolve(bytes), context);
			return (await readFile(path)).length;
		}),
	);
	assert.deepEqual(new Set(sizes), new Set([bytes.length]));
	assert.deepEqual((await readdir(folder)).sort(), ["engine-new.mjs", "engine-other.mjs", "notes.txt"]);
});
