import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

/** The parser's own wasm and a language's. The one-file build has them inside instead: grammars.inside.ts. */
const require = createRequire(import.meta.url);
export const runtime = () => readFile(require.resolve("web-tree-sitter/web-tree-sitter.wasm"));
export const grammar = (lang: string) =>
	readFile(require.resolve(`@vscode/tree-sitter-wasm/wasm/tree-sitter-${lang}.wasm`));
