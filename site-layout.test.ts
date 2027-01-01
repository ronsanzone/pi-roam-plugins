import { beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { COPY } from "./scripts/lib/site-copy.ts";
import { wrapSocialDescription } from "./scripts/lib/social-cards.ts";

const ROOT = resolve(import.meta.dir);
const DOCS = join(ROOT, "docs");

function collectTextFiles(dir: string, acc: string[] = []): string[] {
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		const st = statSync(full);
		if (st.isDirectory()) collectTextFiles(full, acc);
		else if (/\.(html|css|json|svg)$/i.test(entry)) acc.push(full);
	}
	return acc;
}

describe("static catalog site layout & copy hygiene", () => {
	beforeAll(() => {
		// Do not let a previous build hide a regression in the generator.
		const proc = Bun.spawnSync(["bun", "build.ts"], { cwd: ROOT, stderr: "inherit" });
		expect(proc.exitCode).toBe(0);
	}, 30_000);

	test("publishes a PNG social card for the home, design and plugin pages", () => {
		const ogDir = join(DOCS, "assets", "og");
		const base = "https://ronsanzone.github.io/pi-roam-plugins/";
		const pages = [
			{ name: "index", path: "" },
			{ name: "design", path: "design/" },
			...readdirSync(join(DOCS, "plugins")).map((name) => ({ name, path: `plugins/${name}/` })),
		];
		for (const { name, path } of pages) {
			const html = readFileSync(join(DOCS, path, "index.html"), "utf8");
			const url = `${base}assets/og/${name}.png`;
			expect(html).toContain(`<meta property="og:url" content="${base}${path}"/>`);
			expect(html).toContain(`<meta property="og:image" content="${url}"/>`);
			expect(html).toContain('<meta property="og:image:type" content="image/png"/>');
			expect(html).toContain('<meta property="og:image:width" content="1280"/>');
			expect(html).toContain('<meta property="og:image:height" content="640"/>');
			expect(html).toMatch(/<meta property="og:image:alt" content="[^"]+"\/>/);
			expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>');
			expect(html).toContain(`<meta name="twitter:image" content="${url}"/>`);
			const light = readFileSync(join(ogDir, `${name}.png`));
			const dark = readFileSync(join(ogDir, `${name}-dark.png`));
			for (const png of [light, dark]) {
				expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
				expect(png.readUInt32BE(16)).toBe(1280);
				expect(png.readUInt32BE(20)).toBe(640);
			}
			expect(light.equals(dark)).toBe(false);
			const svg = readFileSync(join(ogDir, `${name}.svg`), "utf8");
			expect(svg).toMatch(/@media\s*\(prefers-color-scheme:\s*dark\)/);
			expect(svg).toContain('<desc id="card-description">');
		}
		expect(readFileSync(join(ogDir, "index.svg"), "utf8")).toContain(
			'<title id="card-title">Plugins for Pi Roam</title>',
		);
	});

	test("serves Pi Roam’s Niphra Sans and Mono itself, with their licences", () => {
		const assets = join(DOCS, "assets");
		const css = readFileSync(join(assets, "style.css"), "utf8");
		const urls = [...css.matchAll(/url\('\.(\/fonts\/niphra-[^']+\.woff2)'\)/g)].map((match) => match[1]!);
		expect(urls.length).toBeGreaterThanOrEqual(2);
		for (const url of new Set(urls)) expect(readFileSync(join(assets, url)).subarray(0, 4).toString()).toBe("wOF2");
		for (const name of ["niphra-sans", "niphra-mono"]) {
			const licence = join(dirname(dirname(join(assets, urls[0]!))), "licenses", `${name}.txt`);
			expect(readFileSync(licence, "utf8")).toMatch(/SIL OPEN FONT LICENSE/i);
		}
	});

	test("wraps social card copy at word boundaries and caps overlong text", () => {
		const fits = (s: string) => s.length <= 17;
		expect(wrapSocialDescription("  First line fits.  Short finish. ", fits)).toEqual([
			"First line fits.",
			"Short finish.",
		]);
		expect(wrapSocialDescription("First line fits. Second line then another line", fits, 2)).toEqual([
			"First line fits.",
			"Second line then…",
		]);
		expect(wrapSocialDescription("💻💻💻💻", (s) => s.length <= 6)).toEqual(["💻💻…"]);
	});

	test("links every page to the current stylesheet digest", () => {
		const css = readFileSync(join(DOCS, "assets/style.css"), "utf8");
		const hash = createHash("sha256").update(css).digest("hex").slice(0, 10);
		for (const file of collectTextFiles(DOCS).filter((path) => path.endsWith(".html"))) {
			const href = relative(dirname(file), join(DOCS, "assets/style.css")).replaceAll("\\", "/");
			expect(readFileSync(file, "utf8")).toContain(`<link rel="stylesheet" href="${href}?v=${hash}"`);
		}
	});

	test("a plugin’s page says what it needs, shows it at work and has its install commands once", () => {
		for (const slug of readdirSync(join(DOCS, "plugins"))) {
			const html = readFileSync(join(DOCS, "plugins", slug, "index.html"), "utf8");
			const copy = COPY.get(slug)!;
			expect(html.match(/pi-roam plugin install [^&<]+--yes/g)?.length).toBe(2); // shown, and copied
			expect(html.includes("<dt>Needs</dt>")).toBe(copy.needs !== undefined);
			expect(html.includes("<picture>")).toBe(copy.shots.length > 0);
		}
	});

	test("every picture and link inside the site leads somewhere", () => {
		for (const file of collectTextFiles(DOCS).filter((path) => path.endsWith(".html"))) {
			const html = readFileSync(file, "utf8");
			for (const [, to] of html.matchAll(/(?:href|src|srcset)="([^"#?]+)[^"]*"/g)) {
				if (/^(?:https?:|mailto:)/.test(to!)) continue;
				const target = resolve(dirname(file), to!);
				expect([file, to, existsSync(target)]).toEqual([file, to, true]);
			}
		}
	});

	test("the README and each plugin's own say of it what the site says", () => {
		const readme = readFileSync(join(ROOT, "README.md"), "utf8");
		for (const { slug, line } of COPY.values()) {
			expect(readme).toContain(`](plugins/${slug}/README.md)`);
			expect(readme).toContain(line);
			const own = readFileSync(join(ROOT, "plugins", slug, "README.md"), "utf8").replaceAll("`", "");
			expect(own.split("\n\n")[1]).toBe(line);
		}
	});

	test("renders wide horizontal Pele diagrams with rounded boxes and orthogonal turns", () => {
		const css = readFileSync(join(DOCS, "assets/style.css"), "utf8");
		expect(css).toContain("--pele-radius: 8px;");
		expect(css).toMatch(/\.diagram-wrap > svg\.pele\s*\{[^}]*width: 100%;[^}]*min-width: var\(--diagram-min\)/);
		for (const slug of ["projects"]) {
			const html = readFileSync(join(DOCS, "plugins", slug, "index.html"), "utf8");
			const svg = html.match(/<figure class="diagram-wrap pele-diagram"[^>]*>(<svg [\s\S]*?<\/svg>)/)?.[1] ?? "";
			expect(svg).toContain('class="pele pele-flowchart"');
			expect(svg).toContain("rx:var(--_r)");
			expect(svg).not.toContain("<script");
			expect(html).not.toContain("language-mermaid");
			const [, width, height] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/) ?? [];
			expect(Number(width)).toBeGreaterThan(Number(height));
			const edges = Array.from(svg.matchAll(/<g class="pele-edge"[^>]*><path d="([^"]+)"/g), (m) => m[1]);
			expect(edges.some((path) => path.includes("Q"))).toBe(true);
			for (const path of edges) {
				// Include quadratic control points: each run to and from a corner must be axis-aligned.
				const points = path
					.replace(/[MLQ]/g, " ")
					.trim()
					.split(/\s+/)
					.map((p) => p.split(",").map(Number));
				for (let i = 1; i < points.length; i++) {
					const [x, y] = points[i];
					expect(x === points[i - 1][0] || y === points[i - 1][1]).toBe(true);
				}
			}
		}
	});

	test("never passes raw DOM nodes to assert.equal/notEqual/deepEqual in plugin tests (jsdom inspect OOM guard)", () => {
		const pluginsDir = join(ROOT, "plugins");
		const violations: string[] = [];

		const splitTopLevelArgs = (src: string): string[] => {
			const args: string[] = [];
			let depth = 0;
			let quote: string | null = null;
			let start = 0;
			for (let i = 0; i < src.length; i += 1) {
				const ch = src[i]!;
				if (quote) {
					if (ch === "\\") i += 1;
					else if (ch === quote) quote = null;
					continue;
				}
				if (ch === '"' || ch === "'" || ch === "`") {
					quote = ch;
					continue;
				}
				if (ch === "(" || ch === "[" || ch === "{") depth += 1;
				else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
				else if (ch === "," && depth === 0) {
					args.push(src.slice(start, i).trim());
					start = i + 1;
				}
			}
			const tail = src.slice(start).trim();
			if (tail) args.push(tail);
			return args;
		};

		const isRawDomNodeExpr = (code: string): boolean => {
			// What is quoted is a selector, or a script for a real browser, which answers JSON.
			const expr = code.replace(/(["'`])(?:\\[\s\S]|(?!\1)[^\\])*\1/g, '""');
			if (expr.includes("===") || expr.includes("!==")) return false;
			if (
				/\.(?:length|textContent|innerHTML|outerHTML|value|id|tagName|nodeName|className|getAttribute|hasAttribute|style|dataset|disabled|checked|open|scrollTop|scrollLeft|clientWidth|clientHeight)\b/.test(
					expr,
				)
			) {
				return false;
			}
			return /\b(?:querySelector|closest|getElementById)\s*(?:<[^>]*>)?\s*\(|\.(?:parentElement|parentNode|nextElementSibling|previousElementSibling|firstElementChild|lastElementChild|activeElement)\b/.test(
				expr,
			);
		};

		for (const slug of readdirSync(pluginsDir).sort()) {
			const testDir = join(pluginsDir, slug, "test");
			if (!statSync(join(pluginsDir, slug)).isDirectory()) continue;
			let testFiles: string[] = [];
			try {
				testFiles = readdirSync(testDir).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"));
			} catch {
				continue;
			}
			for (const file of testFiles.sort()) {
				const full = join(testDir, file);
				const src = readFileSync(full, "utf8");
				const assertRe = /assert\.(equal|strictEqual|notEqual|notStrictEqual|deepEqual|deepStrictEqual)\s*\(/g;
				for (const m of src.matchAll(assertRe)) {
					const openParenIdx = m.index! + m[0].length - 1;
					let depth = 1;
					let quote: string | null = null;
					let i = openParenIdx + 1;
					for (; i < src.length && depth > 0; i += 1) {
						const ch = src[i]!;
						if (quote) {
							if (ch === "\\") i += 1;
							else if (ch === quote) quote = null;
							continue;
						}
						if (ch === '"' || ch === "'" || ch === "`") quote = ch;
						else if (ch === "(") depth += 1;
						else if (ch === ")") depth -= 1;
					}
					const body = src.slice(openParenIdx + 1, i - 1);
					const args = splitTopLevelArgs(body).slice(0, 2);
					if (args.some(isRawDomNodeExpr)) {
						const line = src.slice(0, m.index!).split("\n").length;
						violations.push(
							`${slug}/test/${file}:${line}: assert.${m[1]}(${args.join(", ").replace(/\s+/g, " ")})`,
						);
					}
				}
			}
		}

		expect(violations).toEqual([]);
	});

	test("declares migrate iff preference version > 1 across all plugins", () => {
		const pluginsDir = join(ROOT, "plugins");
		const violations: string[] = [];

		for (const slug of readdirSync(pluginsDir).sort()) {
			const plugDir = join(pluginsDir, slug);
			if (!statSync(plugDir).isDirectory()) continue;
			for (const file of readdirSync(plugDir).filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))) {
				const src = readFileSync(join(plugDir, file), "utf8");
				const prefRe = /\.preference(?:<[^>]+>)?\s*\(\s*["']([^"']+)["']\s*,\s*\{([\s\S]*?)\}\s*\)/g;
				for (const m of src.matchAll(prefRe)) {
					const prefName = m[1]!;
					const body = m[2]!;
					const verMatch = body.match(/\bversion\s*:\s*(\d+)\b/);
					if (!verMatch) continue;
					const version = Number(verMatch[1]);
					const hasMigrate = /\bmigrate\s*[:(]/.test(body);
					if (version > 1 !== hasMigrate) {
						violations.push(
							`${slug}/${file}: preference "${prefName}" has version=${version} and migrate=${hasMigrate}`,
						);
					}
				}
			}
		}

		expect(violations).toEqual([]);
	});
});
