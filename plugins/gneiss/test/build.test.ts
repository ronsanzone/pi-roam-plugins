import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const HERE = join(import.meta.dirname, "..");
/** Built beside the packages it needs, and not over the files the other tests are using. */
const ASIDE = join(HERE, ".build-test");

test("what is built and in git is what the source makes", { timeout: 60_000 }, () => {
	const built = [
		"engine-version.ts",
		"THIRD-PARTY.md",
		...readdirSync(join(HERE, "dist")).map((name) => `dist/${name}`),
	];
	const prints = (folder: string) =>
		built.map(
			(name) =>
				`${name} ${createHash("sha256")
					.update(readFileSync(join(folder, name)))
					.digest("hex")}`,
		);
	rmSync(ASIDE, { recursive: true, force: true });
	for (const name of readdirSync(HERE))
		if (!["node_modules", "dist", "test", ".build-test"].includes(name))
			cpSync(join(HERE, name), join(ASIDE, name), { recursive: true });
	execFileSync("node", ["build.mjs"], { cwd: ASIDE });
	assert.deepEqual(prints(HERE), prints(ASIDE), "Run `bun run build` in plugins/gneiss and commit what it writes.");
	rmSync(ASIDE, { recursive: true });
});
