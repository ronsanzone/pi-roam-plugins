import { Marked } from "marked";
import { type MouseEvent, type PointerEvent, useMemo, useState } from "react";
import { type Index, useDesk } from "../state.tsx";

const KEPT = new Set([
	"P",
	"UL",
	"OL",
	"LI",
	"STRONG",
	"EM",
	"CODE",
	"PRE",
	"BLOCKQUOTE",
	"BR",
	"H3",
	"H4",
	"TABLE",
	"THEAD",
	"TBODY",
	"TR",
	"TH",
	"TD",
	"A",
]);
/** `Map<string>` in a sentence is a type, not a tag. */
const markdown = new Marked({ renderer: { html: ({ text }) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;") } });

/** What a name in the text means in this change: a file's path or a symbol's id. */
function meant(text: string, index: Index): string | undefined {
	const path = text.split(":")[0]!;
	if (index.file.has(path)) return path;
	const name = text.replace(/\(.*$/, "");
	const found = [...index.symbol.values()].filter((s) => s.name === name || s.id.endsWith(`#${name}`));
	return found.length ? (found.find((s) => s.change !== "removed") ?? found[0]!).id : undefined;
}

/** A model's Markdown as plain elements: nothing in it that could run, names in the change marked, and the project's words once each. */
function html(text: string, terms: { term: string; means: string }[], index: Index): string {
	const page = new DOMParser().parseFromString(markdown.parse(text, { async: false }), "text/html");
	for (const el of [...page.body.querySelectorAll("*")]) {
		const to = el.tagName === "A" ? el.getAttribute("href") : null;
		if (!KEPT.has(el.tagName) || (el.tagName === "A" && !/^https?:/.test(to ?? ""))) {
			el.replaceWith(page.createTextNode(el.textContent ?? ""));
			continue;
		}
		for (const { name } of [...el.attributes]) if (name !== "start") el.removeAttribute(name);
		if (to)
			for (const [name, value] of [
				["href", to],
				["target", "_blank"],
				["rel", "noreferrer"],
			])
				el.setAttribute(name!, value!);
	}
	for (const code of page.body.querySelectorAll("code")) {
		const to = code.closest("pre") ? undefined : meant(code.textContent!, index);
		if (to) code.dataset.to = to;
	}
	const left = [...terms].sort((a, b) => b.term.length - a.term.length);
	const walk = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
	for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
		if (node.parentElement!.closest("code, dfn")) continue;
		for (const [i, { term, means }] of left.entries()) {
			const hit = new RegExp(`(?<![\\w-])${term.replace(/[^\w\s-]/g, "\\$&")}s?(?![\\w-])`, "i").exec(node.data);
			if (!hit) continue;
			const word = node.splitText(hit.index);
			word.splitText(hit[0].length);
			const dfn = page.createElement("dfn");
			dfn.dataset.means = means;
			dfn.textContent = word.data;
			word.replaceWith(dfn);
			left.splice(i, 1);
			// What is before the word may hold another; what is after comes next anyway.
			walk.currentNode = node;
			break;
		}
	}
	return page.body.innerHTML;
}

/** A page's text. A name from the change opens its code; one of the project's words says what it means. */
export function Telling({ text, terms = [] }: { text: string; terms?: { term: string; means: string }[] }) {
	const { index, open } = useDesk();
	const inner = useMemo(() => html(text, terms, index), [text, terms, index]);
	const [said, setSaid] = useState<{ means: string; x: number; y: number }>();
	const show = (e: MouseEvent | PointerEvent) => {
		const word = (e.target as Element).closest<HTMLElement>("dfn");
		if (!word) return setSaid(undefined);
		const [at, box] = [word.getBoundingClientRect(), e.currentTarget.getBoundingClientRect()];
		setSaid({
			means: word.dataset.means!,
			x: Math.max(0, Math.min(at.left - box.left, box.width - 280)),
			y: at.bottom - box.top + 6,
		});
	};
	return (
		<div
			className="telling"
			onClick={(e) => {
				const to = (e.target as Element).closest<HTMLElement>("code[data-to]")?.dataset.to;
				to ? open(to) : show(e);
			}}
			onPointerOver={(e) => e.pointerType === "mouse" && show(e)}
			onPointerLeave={() => setSaid(undefined)}
		>
			{/* biome-ignore lint: made of plain elements above */}
			<div dangerouslySetInnerHTML={{ __html: inner }} />
			{said && (
				<div className="means" style={{ left: said.x, top: said.y }}>
					{said.means}
				</div>
			)}
		</div>
	);
}
