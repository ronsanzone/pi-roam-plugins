#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

// Only the static site and repository docs. Plugin Markdown also ships in Settings.
const siteFiles = new Set([
	"README.md",
	"DESIGN.md",
	"shared/README.md",
	"build.ts",
	"site-layout.test.ts",
	"scripts/lib/catalog-theme.ts",
	"scripts/lib/site-copy.ts",
	"scripts/lib/site-css.ts",
	"scripts/lib/social-cards.ts",
]);

function siteFile(file: string): boolean {
	return siteFiles.has(file) || file.startsWith("docs/") || file.startsWith("assets/screenshots/");
}

function generated(file: string): boolean {
	return file === "catalog.json" || file === "bun.lock" || file === "icons.test.ts" || file.startsWith("assets/icons/");
}

export function selectPluginsForChangedFiles(changedFiles: readonly string[], allSlugs: readonly string[]): string[] {
	if (!changedFiles.length) return [...allSlugs];
	if (changedFiles.every(siteFile)) return [];
	const touched = new Set<string>();
	for (const file of changedFiles) {
		// What every version bump or new icon rewrites. Alone, they still run everything.
		if (generated(file) || siteFile(file)) continue;
		const match = /^plugins\/([^/]+)\//.exec(file);
		if (match && allSlugs.includes(match[1]!)) {
			touched.add(match[1]!);
			continue;
		}
		// Any shared source or script, root package.json, or workflow change runs all plugin checks.
		return [...allSlugs];
	}
	return touched.size > 0 ? [...touched].sort() : [...allSlugs];
}

export function diffRange(event: string, base: string, head: string): string | undefined {
	const valid = (sha: string) => /^[0-9a-f]{40}$/.test(sha) && !/^0+$/.test(sha);
	if (!valid(base) || !valid(head)) return;
	if (event === "pull_request") return `${base}...${head}`;
	if (event === "push") return `${base}..${head}`;
}

if (import.meta.main) {
	const root = resolve(import.meta.dir, "..");
	const entries = await readdir(join(root, "plugins"), { withFileTypes: true });
	const slugs = entries
		.filter((e) => e.isDirectory() && !e.name.startsWith("."))
		.map((e) => e.name)
		.sort();
	const { EVENT_NAME = "", BASE_SHA = "", HEAD_SHA = "", GITHUB_OUTPUT } = process.env;
	const range = diffRange(EVENT_NAME, BASE_SHA, HEAD_SHA);
	let files: string[] = [];
	if (range) {
		// See both ends of a rename. NUL separates paths even when a name contains a newline.
		const diff = Bun.spawnSync(["git", "diff", "--no-renames", "--name-only", "-z", range, "--"], { cwd: root });
		if (diff.exitCode === 0) files = diff.stdout.toString().split("\0").filter(Boolean);
	}
	const selected = selectPluginsForChangedFiles(files, slugs);
	const siteOnly = files.length > 0 && selected.length === 0 && files.every(siteFile);
	const csv = selected.join(",");
	// One CI job each, so a run takes as long as its slowest plugin.
	const suites = JSON.stringify(selected.filter((slug) => existsSync(join(root, "plugins", slug, "test"))));
	if (GITHUB_OUTPUT)
		await Bun.write(GITHUB_OUTPUT, `plugins=${csv}\nsuites=${suites}\n`);
	console.log(siteOnly ? "Site only: repository tests and static build" : `Plugin checks: ${csv}`);
}
