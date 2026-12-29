// @ts-nocheck: esbuild's `binary` loader makes each a Uint8Array
import go from "@vscode/tree-sitter-wasm/wasm/tree-sitter-go.wasm";
import java from "@vscode/tree-sitter-wasm/wasm/tree-sitter-java.wasm";
import javascript from "@vscode/tree-sitter-wasm/wasm/tree-sitter-javascript.wasm";
import python from "@vscode/tree-sitter-wasm/wasm/tree-sitter-python.wasm";
import rust from "@vscode/tree-sitter-wasm/wasm/tree-sitter-rust.wasm";
import tsx from "@vscode/tree-sitter-wasm/wasm/tree-sitter-tsx.wasm";
import typescript from "@vscode/tree-sitter-wasm/wasm/tree-sitter-typescript.wasm";
import inside from "web-tree-sitter/web-tree-sitter.wasm";

export const runtime = async () => inside;
export const grammar = async (lang) => ({ go, java, javascript, python, rust, tsx, typescript })[lang];
