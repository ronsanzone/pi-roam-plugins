import { Language, type Node, Parser, Query } from "web-tree-sitter";
import type { Sym } from "../model/types.ts";
import { grammar, runtime } from "./grammars.ts";

/** A declaration as one version of a file has it. */
export interface Decl {
	/** `Outer.name` */
	qual: string;
	name: string;
	kind: Sym["kind"];
	line: number;
	endLine: number;
	exported: boolean;
	sig: string;
	/** The body without its spacing, to find the same code elsewhere. */
	shape: number;
}

export interface Ref {
	name: string;
	line: number;
	kind: "calls" | "uses";
	/** `x.name(…)`: could be anyone's. */
	member: boolean;
}

export interface Outline {
	decls: Decl[];
	refs: Ref[];
	/** Imported name → where from. */
	imports: Map<string, string>;
}

const TS_DECLS = `
(function_declaration name: (identifier) @n) @function
(generator_function_declaration name: (identifier) @n) @function
(class_declaration name: (type_identifier) @n) @class
(abstract_class_declaration name: (type_identifier) @n) @class
(interface_declaration name: (type_identifier) @n) @interface
(type_alias_declaration name: (type_identifier) @n) @type
(enum_declaration name: (identifier) @n) @enum
(class_body (method_definition name: (_) @n) @method)
(program (lexical_declaration (variable_declarator name: (identifier) @n)) @const)
(program (export_statement (lexical_declaration (variable_declarator name: (identifier) @n))) @const)
`;
const TS_REFS = `
(call_expression function: (identifier) @call)
(call_expression function: (member_expression property: (property_identifier) @member))
(new_expression constructor: (identifier) @call)
(import_specifier name: (identifier) @import)
(import_clause (identifier) @import)
(identifier) @use
(type_identifier) @use
`;
const JSX_REFS = `
(jsx_opening_element name: (identifier) @call)
(jsx_self_closing_element name: (identifier) @call)
`;

const QUERIES: Record<string, { decls: string; refs: string }> = {
	typescript: { decls: TS_DECLS, refs: TS_REFS },
	tsx: { decls: TS_DECLS, refs: TS_REFS + JSX_REFS },
	javascript: {
		decls: `
(function_declaration name: (identifier) @n) @function
(generator_function_declaration name: (identifier) @n) @function
(class_declaration name: (identifier) @n) @class
(class_body (method_definition name: (_) @n) @method)
(program (lexical_declaration (variable_declarator name: (identifier) @n)) @const)
(program (export_statement (lexical_declaration (variable_declarator name: (identifier) @n))) @const)`,
		refs: `
(call_expression function: (identifier) @call)
(call_expression function: (member_expression property: (property_identifier) @member))
(new_expression constructor: (identifier) @call)
(import_specifier name: (identifier) @import)
(identifier) @use`,
	},
	python: {
		decls: `
(function_definition name: (identifier) @n) @function
(class_definition name: (identifier) @n) @class`,
		refs: `
(call function: (identifier) @call)
(call function: (attribute attribute: (identifier) @member))
(identifier) @use`,
	},
	go: {
		decls: `
(function_declaration name: (identifier) @n) @function
(method_declaration name: (field_identifier) @n) @method
(type_declaration (type_spec name: (type_identifier) @n type: (interface_type))) @interface
(type_declaration (type_spec name: (type_identifier) @n type: (struct_type))) @class`,
		refs: `
(call_expression function: (identifier) @call)
(call_expression function: (selector_expression field: (field_identifier) @member))
(identifier) @use
(type_identifier) @use`,
	},
	rust: {
		decls: `
(function_item name: (identifier) @n) @function
(struct_item name: (type_identifier) @n) @class
(enum_item name: (type_identifier) @n) @enum
(trait_item name: (type_identifier) @n) @interface
(type_item name: (type_identifier) @n) @type
(impl_item type: (_) @n) @class`,
		refs: `
(call_expression function: (identifier) @call)
(call_expression function: (field_expression field: (field_identifier) @member))
(call_expression function: (scoped_identifier name: (identifier) @call))
(identifier) @use
(type_identifier) @use`,
	},
	java: {
		decls: `
(class_declaration name: (identifier) @n) @class
(interface_declaration name: (identifier) @n) @interface
(enum_declaration name: (identifier) @n) @enum
(method_declaration name: (identifier) @n) @method`,
		refs: `
(method_invocation name: (identifier) @member)
(object_creation_expression type: (type_identifier) @call)
(type_identifier) @use`,
	},
};

/** Declarations whose insides are the contract: shown whole. */
const WHOLE = new Set(["interface", "type", "enum"]);
/** What may hold declarations we list. A function's inner functions are its own business. */
const HOLDS = new Set(["class", "interface", "module"]);

interface Lang {
	parser: Parser;
	decls: Query;
	refs: Query;
}
const langs = new Map<string, Promise<Lang | null>>();
let ready: Promise<void> | undefined;

function load(lang: string): Promise<Lang | null> {
	const queries = QUERIES[lang];
	if (!queries) return Promise.resolve(null);
	let entry = langs.get(lang);
	if (!entry) {
		entry = (async () => {
			ready ??= runtime().then((wasmBinary) => Parser.init({ wasmBinary }));
			await ready;
			const language = await Language.load(await grammar(lang));
			const parser = new Parser();
			parser.setLanguage(language);
			return { parser, decls: new Query(language, queries.decls), refs: new Query(language, queries.refs) };
		})();
		langs.set(lang, entry);
	}
	return entry;
}

/** What a file declares and what it mentions of `names`. */
export async function outline(lang: string, text: string, names: ReadonlySet<string> | null): Promise<Outline | null> {
	const tools = await load(lang);
	if (!tools) return null;
	const tree = tools.parser.parse(text);
	if (!tree) return null;
	const decls: Decl[] = [];
	const open: { end: number; kind: string; qual: string }[] = [];
	for (const match of tools.decls.matches(tree.rootNode)) {
		const nameNode = match.captures.find((c) => c.name === "n")!.node;
		const whole = match.captures.find((c) => c.name !== "n")!;
		const node = whole.node;
		while (open.length && open.at(-1)!.end <= node.startIndex) open.pop();
		const outer = open.at(-1);
		if (outer && !HOLDS.has(outer.kind)) continue;
		const kind = whole.name as Sym["kind"];
		const name = nameNode.text;
		const qual = outer ? `${outer.qual}.${name}` : name;
		open.push({ end: node.endIndex, kind, qual });
		const parent = node.parent;
		const exported = parent?.type === "export_statement" || node.type === "export_statement";
		const outerNode = exported && parent?.type === "export_statement" ? parent : node;
		decls.push({
			qual,
			name,
			kind: kind === "const" && isFunction(node) ? "function" : kind,
			line: outerNode.startPosition.row + 1,
			endLine: outerNode.endPosition.row + 1,
			exported:
				exported || lang === "python"
					? !name.startsWith("_")
					: /^(pub|public)\b/.test(node.text.slice(0, 8)) || (lang === "go" && /^[A-Z]/.test(name)),
			sig: signature(text, outerNode, node, kind),
			shape: hash(text.slice(node.startIndex, node.endIndex)),
		});
	}
	const refs: Ref[] = [];
	const imports = new Map<string, string>();
	if (names) {
		const seen = new Set<number>();
		for (const { name: capture, node } of tools.refs.captures(tree.rootNode)) {
			if (capture === "use" && seen.has(node.startIndex)) continue;
			const name = node.text;
			if (!names.has(name)) continue;
			seen.add(node.startIndex);
			if (capture === "import") {
				let up: Node | null = node;
				while (up && up.type !== "import_statement") up = up.parent;
				const from = up?.childForFieldName("source")?.text.slice(1, -1);
				if (from) imports.set(name, from);
				continue;
			}
			const kind = capture === "use" ? "uses" : "calls";
			// The same node is captured once as a call and once as a use, in either order.
			const last = refs.at(-1);
			if (
				last &&
				last.name === name &&
				last.line === node.startPosition.row + 1 &&
				last.kind === "uses" &&
				kind === "calls"
			)
				refs.pop();
			refs.push({ name, line: node.startPosition.row + 1, kind, member: capture === "member" });
		}
	}
	tree.delete();
	return { decls, refs, imports };
}

const assigned = (node: Node): Node | null => {
	const inner =
		node.type === "export_statement" ? node.namedChildren.find((c) => c?.type === "lexical_declaration") : node;
	return inner?.namedChildren.find((c) => c?.type === "variable_declarator")?.childForFieldName("value") ?? null;
};
const isFunction = (node: Node) =>
	/^(arrow_function|function_expression|generator_function)$/.test(assigned(node)?.type ?? "");

function signature(text: string, outer: Node, node: Node, kind: string): string {
	if (WHOLE.has(kind)) return clip(text.slice(outer.startIndex, node.endIndex), 60);
	const body = node.childForFieldName("body") ?? assigned(node)?.childForFieldName("body");
	if (body)
		return clip(
			text
				.slice(outer.startIndex, body.startIndex)
				.trimEnd()
				.replace(/\s*(=>|=|:)$/, ""),
			40,
		);
	return clip(text.slice(outer.startIndex, node.endIndex), 6);
}

function clip(text: string, lines: number): string {
	const all = text.split("\n");
	return all.length <= lines ? text : `${all.slice(0, lines).join("\n")}\n…`;
}

/** FNV-1a over everything but spacing. */
function hash(text: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if (code === 32 || code === 9 || code === 10 || code === 13) continue;
		h = Math.imul(h ^ code, 0x01000193);
	}
	return h >>> 0;
}
