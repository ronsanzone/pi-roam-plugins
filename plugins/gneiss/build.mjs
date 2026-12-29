// What Pi's own plugin build refuses (dynamic imports, workers, wasm): the page as one script that takes React from Pi,
// the highlighter's worker, and the engine as one file with its grammars inside. Run before `pi-roam apply`.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";

/** The packages whose code is in what we ship, each with its folder, for THIRD-PARTY.md. */
const inside = new Map();
const build = async (options) => {
	const { metafile } = await bundle({ ...options, metafile: true });
	for (const { inputs } of Object.values(metafile.outputs))
		for (const [path, { bytesInOutput }] of Object.entries(inputs)) {
			const [, folder, name] = path.match(/(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//) ?? [];
			if (name && bytesInOutput > 0) inside.set(name, folder);
		}
};

/** Shiki and the theme catalogs are 10 MB nobody sees here: the colors are Pi's, through @pierre/highlights. */
const noShiki = {
	name: "no-shiki",
	setup(b) {
		b.onResolve({ filter: /^(shiki($|\/)|@pierre\/theming\/themes$|@pierre\/highlights\/themes\/loader$)/ }, (a) => ({
			path: a.path,
			namespace: "none",
		}));
		b.onLoad({ filter: /.*/, namespace: "none" }, () => ({
			contents:
				"const none=()=>{};export const themes={getTheme:none},bundledLanguages={},INITIAL=null,EncodedTokenMetadata={},createCssVariablesTheme=none,normalizeTheme=(t)=>t,createOnigurumaEngine=none,createJavaScriptRegexEngine=none,createHighlighterCore=()=>{throw Error('no shiki')};export default {}",
			loader: "js",
		}));
	},
};
/** sheets.ts for the inline styles of @pierre/diffs. A place that is no longer as it was fails the build. */
const noInlineStyles = {
	name: "no-inline-styles",
	setup(b) {
		const sheets = new URL("sheets.ts", import.meta.url).pathname;
		const swap = (filter, swaps) =>
			b.onLoad({ filter }, async ({ path }) => {
				let contents = await readFile(path, "utf8");
				for (const [from, to] of swaps) {
					if (!contents.includes(from)) throw new Error(`${path} changed: no ${from}`);
					contents = contents.replace(from, to);
				}
				return {
					contents: `import{styleNumber as __s,sheetNode as __n}from${JSON.stringify(sheets)};${contents}`,
					loader: "js",
				};
			});
		swap(/@pierre\/diffs\/dist\/utils\/hastToHtml\.js$/, [
			['attribute = `style="${escapeAttribute(value)}"`;', 'attribute = `data-s="${__s(value)}"`;'],
			[
				"	return {\n		name,",
				'	if (name === "style") return { name: "data-s", value: __s(String(value)) };\n	return {\n		name,',
			],
		]);
		const node = [['document.createElement("style")', "__n()"]];
		swap(/@pierre\/diffs\/dist\/utils\/hostTheme\.js$/, node);
		swap(/@pierre\/diffs\/dist\/utils\/createUnsafeCSSStyleNode\.js$/, node);
	},
};
const grammarsInside = {
	name: "grammars-inside",
	setup(b) {
		b.onResolve({ filter: /\/grammars\.ts$/ }, () => ({
			path: new URL("src/engine/grammars.inside.ts", import.meta.url).pathname,
			external: false,
		}));
	},
};
const common = {
	bundle: true,
	minify: true,
	legalComments: "none",
	jsx: "automatic",
	define: { "process.env.NODE_ENV": '"production"' },
};
const page = { ...common, platform: "browser", target: "es2022", plugins: [noShiki, noInlineStyles] };

// `.JS`: Pi takes the first `.js` it finds for the facet's own script.
await build({
	...page,
	entryPoints: ["view.tsx"],
	outfile: "dist/view.JS",
	format: "cjs",
	external: ["react", "react-dom", "react/jsx-runtime"],
	banner: { js: "globalThis.__gneissView=(require)=>{var module={exports:{}},exports=module.exports;" },
	footer: { js: ";return module.exports};" },
});
await build({
	...page,
	entryPoints: [fileURLToPath(import.meta.resolve("@pierre/diffs/worker/worker.js"))],
	outfile: "dist/worker.JS",
	format: "esm",
	define: { ...common.define, __DIFFS_WORKER__: "true" },
});
// Nesting stays as written; every browser Pi runs in has it.
await build({ ...common, entryPoints: ["src/ui/style.css"], outfile: "dist/view.css" });
await build({
	...common,
	platform: "node",
	target: "node22",
	entryPoints: ["src/engine/cli.ts"],
	outfile: "dist/engine.mjs",
	format: "esm",
	loader: { ".wasm": "binary" },
	plugins: [grammarsInside],
	banner: { js: 'import{createRequire as __r}from"node:module";const require=__r(import.meta.url);' },
});
// Pi reloads a facet when its source changed, and the engine is a file beside it: its fingerprint is source.
const engine = createHash("sha256").update(readFileSync("dist/engine.mjs")).digest("hex").slice(0, 12);
writeFileSync("engine-version.ts", `// Written by build.mjs.\nexport const ENGINE = "${engine}";\n`);
for (const name of ["view.JS", "worker.JS", "view.css", "engine.mjs"])
	console.log(name, Math.round(statSync(`dist/${name}`).size / 1024), "KB");

const fenced = (text) => `\`\`\`\`text\n${text.trim()}\n\`\`\`\``;
const parts = [...inside]
	.sort(([a], [b]) => (a < b ? -1 : 1))
	.map(([name, folder]) => {
		const { version, license, author } = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
		const files = readdirSync(folder)
			.filter((file) => /^(licen[cs]e|notice|copying)/i.test(file))
			.sort();
		const own = files.map((file) => fenced(readFileSync(`${folder}/${file}`, "utf8")));
		return `## ${name} ${version}\n\n${license}${files.length ? "" : `, by ${author?.name ?? author}`}\n${own.map((text) => `\n${text}\n`).join("")}`;
	});
writeFileSync(
	"THIRD-PARTY.md",
	`# Third-party code

Written by build.mjs. The files in \`dist/\` hold code of the packages below.

Changed for this plugin, by build.mjs: \`utils/hastToHtml.js\`, \`utils/hostTheme.js\` and \`utils/createUnsafeCSSStyleNode.js\` of @pierre/diffs use stylesheets instead of inline styles.

@vscode/tree-sitter-wasm holds these grammars, all under the MIT License: tree-sitter-go, tree-sitter-javascript (Copyright (c) 2014 Max Brunsfeld), tree-sitter-python (Copyright (c) 2016 Max Brunsfeld), tree-sitter-typescript (Copyright (c) 2017 Max Brunsfeld), tree-sitter-java (Copyright (c) 2017 Ayman Nadeem) and tree-sitter-rust (Copyright (c) 2017 Maxim Sokolov).

${parts.join("\n")}`,
);
