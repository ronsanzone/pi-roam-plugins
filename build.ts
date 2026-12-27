#!/usr/bin/env bun
/** Builds the site into ./docs: the home page, a page for each plugin, and the design page. See DESIGN.md. */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { marked } from "marked";
import { render as renderPele } from "pele";
import { ICON_ITEMS, renderIconInner } from "./scripts/generate-icons.ts";
import { publishCatalogFonts } from "./scripts/lib/catalog-theme.ts";
import { COPY, GROUPS, type PluginCopy } from "./scripts/lib/site-copy.ts";
import { SITE_CSS } from "./scripts/lib/site-css.ts";
import { OG_HEIGHT, OG_WIDTH, type SocialCard, writeSocialCards } from "./scripts/lib/social-cards.ts";
import type { Catalog, CatalogEntry } from "./scripts/sync-catalog.ts";

const ROOT = resolve(import.meta.dir);
const OUT = join(ROOT, "docs");
const SITE_URL = "https://ronsanzone.github.io/pi-roam-plugins";
const REPO_URL = "https://github.com/ronsanzone/pi-roam-plugins";
const ROAM_URL = "https://pi.dev/roam";

const catalog = JSON.parse(readFileSync(join(ROOT, "catalog.json"), "utf8")) as Catalog;
const entries = new Map(catalog.plugins.map((each) => [each.slug, each]));
for (const slug of entries.keys()) if (!COPY.has(slug)) throw new Error(`scripts/lib/site-copy.ts says nothing of ${slug}`);
for (const slug of COPY.keys()) if (!entries.has(slug)) throw new Error(`scripts/lib/site-copy.ts names ${slug}, which is no plugin here`);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "design"), { recursive: true });
mkdirSync(join(OUT, "assets", "og"), { recursive: true });
writeFileSync(join(OUT, ".nojekyll"), "");
writeFileSync(join(OUT, "catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`);
for (const dir of ["icons", "screenshots"]) cpSync(join(ROOT, "assets", dir), join(OUT, "assets", dir), { recursive: true });

const css = `${publishCatalogFonts(join(OUT, "assets"))}\n${SITE_CSS}`;
const cssHash = createHash("sha256").update(css).digest("hex").slice(0, 10);
writeFileSync(join(OUT, "assets", "style.css"), css);

function esc(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const icon = (slug: string, size: number, cls = "") => {
	const small = size <= 24;
	return `<svg${cls ? ` class="${cls}"` : ""} viewBox="${small ? "8 8 48 48" : "0 0 64 64"}" width="${size}" height="${size}" fill="none" aria-hidden="true">\n${renderIconInner(slug, "adaptive", small)}\n</svg>`;
};

/** The size of a WebP file as `cwebp` writes it (its `VP8 ` or `VP8X` head), so the page keeps the picture's room. */
function webpSize(file: string): { width: number; height: number } {
	const b = readFileSync(file);
	if (b.toString("latin1", 12, 16) === "VP8X") return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
	return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}

/** A plugin's picture by day or night, and on a narrow screen the one taken on a phone. */
function shot(copy: PluginCopy, root: string, eager = false): string {
	if (copy.shots.length === 0) return "";
	const whole = copy.shots.includes("wide");
	const file = (shape: string, scheme: string) => `assets/screenshots/${copy.slug}-${shape}-${scheme}.webp`;
	const source = (shape: string, scheme: string, media: string) => {
		const { width, height } = webpSize(join(ROOT, file(shape, scheme)));
		return `<source media="${media}" srcset="${root}${file(shape, scheme)}" width="${width}" height="${height}"/>`;
	};
	const main = whole ? "wide" : "phone";
	const narrow = "(max-width: 44rem)";
	const dark = "(prefers-color-scheme: dark)";
	const { width, height } = webpSize(join(ROOT, file(main, "light")));
	return `<figure class="shot${whole ? "" : " phone"}">
      <picture>
        ${whole && copy.shots.includes("phone") ? `${source("phone", "dark", `${narrow} and ${dark}`)}\n        ${source("phone", "light", narrow)}\n        ` : ""}${source(main, "dark", dark)}
        <img src="${root}${file(main, "light")}" width="${width}" height="${height}" alt="${esc(copy.alt ?? "")}"${eager ? "" : ' loading="lazy"'}/>
      </picture>${copy.caption ? `\n      <figcaption>${esc(copy.caption)}</figcaption>` : ""}
    </figure>`;
}

const command = (lines: string) =>
	`<div class="cmd"><pre><code>${esc(lines)}</code></pre><button type="button" data-copy="${esc(lines.replaceAll("\n", " && "))}">Copy</button></div>`;

const diagramFontSize = 14;
let diagramCounter = 0;

marked.use({
	renderer: {
		code({ text, lang }) {
			if (lang?.trim().toLowerCase() !== "mermaid") return false;
			diagramCounter += 1;
			const { svg, width } = renderPele(text, {
				fontSize: diagramFontSize,
				idPrefix: `pele-${diagramCounter}-`,
				config: {
					flowchart: { curve: "step", nodeSpacing: 30, rankSpacing: 36, wrappingWidth: 220 },
					state: { curve: "step" },
					class: { curve: "step" },
					er: { curve: "step" },
				},
			});
			// Keep labels at least 12px tall when the viewport is narrower than the diagram.
			const minWidth = Math.ceil((width * 12) / diagramFontSize);
			return `<figure class="diagram-wrap pele-diagram" style="--diagram-min: ${minWidth}px">${svg}</figure>\n`;
		},
	},
});

/** A README's or CHANGELOG's HTML, without the title it starts with. Links to files of the repository lead to GitHub. */
function article(markdown: string, folder: string): string {
	return (marked.parse(markdown.replace(/^# .+\r?\n+/, "")) as string)
		.replace(/<table>([\s\S]*?)<\/table>/g, '<div class="table-wrap"><table>$1</table></div>')
		.replace(/href="(?!https?:|#|mailto:)([^"]+)"/g, (_, to: string) => {
			const sibling = to.match(/^\.\.\/([a-z]+)\/README\.md(#.*)?$/);
			if (sibling && entries.has(sibling[1]!)) return `href="../${sibling[1]}/${sibling[2] ?? ""}"`;
			return `href="${new URL(to, `${REPO_URL}/blob/main/${folder}`).href}"`;
		});
}

const socialCards = new Map<string, SocialCard>();

function page(opts: { title: string; card: string; description: string; path: string; name: string; icon: string; nav?: "design"; body: string }): void {
	const root = "../".repeat(opts.path.split("/").length - 1);
	const url = `${SITE_URL}/${opts.path}`;
	const image = `${SITE_URL}/assets/og/${opts.name}.png`;
	const alt = `${opts.card}: ${opts.description}`;
	socialCards.set(opts.name, { title: opts.card, description: opts.description, icon: opts.icon });
	const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${esc(opts.title)}</title>
  <meta name="description" content="${esc(opts.description)}"/>
  <link rel="canonical" href="${url}"/>
  <meta property="og:type" content="website"/>
  <meta property="og:site_name" content="pi-roam-plugins"/>
  <meta property="og:url" content="${url}"/>
  <meta property="og:title" content="${esc(opts.title)}"/>
  <meta property="og:description" content="${esc(opts.description)}"/>
  <meta property="og:image" content="${image}"/>
  <meta property="og:image:type" content="image/png"/>
  <meta property="og:image:width" content="${OG_WIDTH}"/>
  <meta property="og:image:height" content="${OG_HEIGHT}"/>
  <meta property="og:image:alt" content="${esc(alt)}"/>
  <meta name="twitter:card" content="summary_large_image"/>
  <meta name="twitter:title" content="${esc(opts.title)}"/>
  <meta name="twitter:description" content="${esc(opts.description)}"/>
  <meta name="twitter:image" content="${image}"/>
  <meta name="twitter:image:alt" content="${esc(alt)}"/>
  <link rel="icon" type="image/svg+xml" href="${root}assets/icons/brand.svg"/>
  <link rel="stylesheet" href="${root}assets/style.css?v=${cssHash}"/>
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="topbar">
    <a class="brand" href="${root || "./"}">${icon("brand", 32)}pi-roam-plugins</a>
    <nav aria-label="Site">
      <a href="${root || "./"}#install">Install</a>
      <a class="extra" href="${root}design/"${opts.nav === "design" ? ' aria-current="page"' : ""}>Design</a>
      <a href="${REPO_URL}">GitHub</a>
    </nav>
  </header>
  <main id="main">
${opts.body}
  </main>
  <footer class="site-footer">
    <div>
      <p><a href="https://github.com/ronsanzone">Ron Sanzone</a>. <a href="${REPO_URL}/blob/main/LICENSE">MIT License</a>. Not affiliated with Earendil.</p>
      <p>Icon style and first version of this site: <a href="https://github.com/rcarmo/pi-roam-plugins">Rui Carmo</a>. Screenshots use sample data.</p>
    </div>
    <nav aria-label="More"><a href="${root}design/">Design</a><a href="${root}catalog.json">Catalog as JSON</a></nav>
  </footer>
  <script>
    for (const button of document.querySelectorAll("[data-copy]")) button.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(button.dataset.copy); button.textContent = "Copied"; } catch { button.textContent = "Select it"; }
      setTimeout(() => { button.textContent = "Copy"; }, 1600);
    });
  </script>
</body>
</html>
`;
	mkdirSync(join(OUT, opts.path), { recursive: true });
	writeFileSync(join(OUT, opts.path, "index.html"), html);
}

function pluginPage(entry: CatalogEntry, copy: PluginCopy): void {
	const read = (name: string) => readFileSync(join(ROOT, entry.path, name), "utf8");
	const install = `pi-roam plugin install ${entry.install.source} --yes\n${entry.install.enable}`;
	const readme = read("README.md").replace(/\r?\n## Installation\r?\n+```(?:sh|bash)?\r?\n([^`]+)```\s*$/, (section, lines: string) =>
		lines.trim() === install ? "\n" : section,
	)
		// The head of the page has the first paragraph and the needs.
		.replace(/^(# .+\r?\n+)[^\n]+\n+(?:Needs: [^\n]+\n+)?/, "$1");
	const thirdParty = existsSync(join(ROOT, entry.path, "THIRD-PARTY.md"));
	const facts = [
		...(copy.needs ? [["Needs", copy.needs]] : []),
		...(copy.fork ? [["Fork of", copy.fork]] : []),
		["Version", entry.version],
		["Pi Roam", `${entry.compatibleVersions.replace("^", "")} or newer`],
	].map(([name, text]) => `<div><dt>${name}</dt><dd>${esc(text!)}</dd></div>`);
	const source = `${REPO_URL}/tree/main/${entry.path}`;
	facts.push(`<div><dt>Source</dt><dd><a href="${source}">GitHub</a>${thirdParty ? `, <a href="${REPO_URL}/blob/main/${entry.path}/THIRD-PARTY.md">third-party licenses</a>` : ""}</dd></div>`);
	page({
		title: `${entry.title} · Pi Roam plugin`,
		card: entry.title,
		description: copy.line,
		path: `plugins/${entry.slug}/`,
		name: entry.slug,
		icon: entry.slug,
		body: `    <div class="wide">
      <p class="back"><a href="../../">All plugins</a></p>
      <div class="head">${icon(entry.slug, 84)}<h1>${esc(entry.title)}</h1><p class="line">${esc(copy.line)}</p></div>
      ${shot(copy, "../../", true)}
      <dl class="facts">${facts.join("")}</dl>
      <div class="get">${command(install)}</div>
    </div>
    <article class="prose">
${article(readme, `${entry.path}/`)}
      <details><summary>Changelog</summary>
${article(read("CHANGELOG.md"), `${entry.path}/`)}
      </details>
    </article>`,
	});
}

for (const entry of catalog.plugins) pluginPage(entry, COPY.get(entry.slug)!);

const row = (copy: PluginCopy) => `          <li class="plugin">
            ${icon(copy.slug, 52)}
            <div><h3><a href="plugins/${copy.slug}/">${esc(entries.get(copy.slug)!.title)}</a></h3><p>${esc(copy.line)}</p>${copy.needs ? `<p class="needs">Needs ${esc(copy.needs[0]!.toLowerCase() + copy.needs.slice(1))}</p>` : ""}</div>
          </li>`;

const show = (slug: string) => `    <section class="wide show">
      <h2><a href="plugins/${slug}/">${esc(entries.get(slug)!.title)}</a></h2>
      ${shot(COPY.get(slug)!, "")}
    </section>`;

page({
	title: "Plugins for Pi Roam",
	card: "Plugins for Pi Roam",
	description: `${catalog.plugins.length} plugins by Ron Sanzone. MIT License.`,
	path: "",
	name: "index",
	icon: "brand",
	body: `    <section class="wide hero">
      <div>
        <h1>Plugins for Pi Roam</h1>
        <p>${catalog.plugins.length} plugins for <a href="${ROAM_URL}">Pi Roam</a>. All are off until you turn them on.</p>
        <div class="actions"><a class="button" href="#install">Install</a><a href="${REPO_URL}">GitHub</a></div>
      </div>
      ${icon("brand", 208, "mark")}
    </section>
    <section class="wide groups" id="plugins" aria-label="Plugins">
${GROUPS.map(({ title, plugins }) => `      <div>
        <h2>${esc(title)}</h2>
        <ul class="plugins">
${plugins.map(row).join("\n")}
        </ul>
      </div>`).join("\n")}
    </section>
${["projects", "wake", "themes", "duo"].map(show).join("\n")}
    <section class="wide install" id="install">
      <h2>Install</h2>
      <div class="steps">
        <p>Needs Pi Roam ${esc(catalog.plugins[0]!.compatibleVersions.replace("^", ""))} or newer. With Pi running, on the same computer:</p>
        ${command(`pi-roam plugin install ${catalog.source} --yes`)}
        <p>Then turn plugins on under <b>Settings → This Pi → Plugins → Yours</b>.</p>
      </div>
    </section>`,
});

const specimen = ICON_ITEMS.map(({ slug, title }) => `<figure><div>${icon(slug, 72)}${icon(slug, 20)}</div><figcaption>${esc(title)}</figcaption></figure>`).join("\n");
page({
	title: "Design · pi-roam-plugins",
	card: "Design",
	description: "Icons, colors and type of pi-roam-plugins.",
	path: "design/",
	name: "design",
	icon: "_default",
	nav: "design",
	body: `    <div class="wide"><div class="head">${icon("_default", 84)}<h1>Design</h1></div>
      <div class="specimen">${specimen}</div></div>
    <article class="prose">
${article(readFileSync(join(ROOT, "DESIGN.md"), "utf8"), "")}
    </article>`,
});

await writeSocialCards(join(OUT, "assets", "og"), socialCards);
console.log(`Built the site in ./docs: ${catalog.plugins.length} plugins, style ${cssHash}.`);
