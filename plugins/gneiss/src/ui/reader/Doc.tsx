import { memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	type Block,
	blocksOf,
	type Diff,
	diffBlocks,
	htmlOf,
	isDocument,
	locate,
	type Mark,
	occurrences,
} from "../../model/blocks.ts";
import type { Anchor, Note } from "../../model/marks.ts";
import { Count, Ring } from "../bits.tsx";
import { useHost } from "../host.ts";
import { TOUCH } from "../notes/Panel.tsx";
import { Thread } from "../notes/Thread.tsx";
import { useDesk } from "../state.tsx";

type Lines = Extract<Anchor, { kind: "lines" }>;
type Chosen = Pick<Lines, "side" | "line" | "endLine" | "words" | "nth">;
/** Beyond this a page would be slow, and it is no document one reads. */
const LARGE = 2_000_000;
/** As much as a note needs to be found again and to say what it is about. */
const LONG = 2_000;

const texts = new Map<string, { old: string; new: string }>();
/** Where one was in a document, by its name here: the block at the top edge and how far through it that is. */
const places = new Map<string, { block: number; through: number }>();

/** The documents of a part as one reads them, one at a time, with what changed marked in the text. */
export function Docs({ paths }: { paths: string[] }) {
	const { review, view, go, states } = useDesk();
	const [first] = useState(
		() => paths.find((p) => states.get(p) === "changed") ?? paths.find((p) => states.get(p) !== "read") ?? paths[0]!,
	);
	const path = view.path && paths.includes(view.path) ? view.path : paths.includes(first) ? first : paths[0]!;
	return (
		<div className="docs">
			{paths.length > 1 && (
				<div className="names">
					{paths.map((p) => (
						<button
							type="button"
							key={p}
							data-on={p === path || undefined}
							title={p}
							onClick={() => go({ path: p, symbol: undefined, tab: "doc" })}
						>
							<Ring state={states.get(p)!} /> {p.split("/").slice(-2).join("/")}
						</button>
					))}
				</div>
			)}
			<Doc key={`${review.place} ${path}`} path={path} />
		</div>
	);
}

function Doc({ path }: { path: string }) {
	const { review, index, view, go, open, notes, openNote, setOpenNote, annotate, since, states, read, markRead } =
		useDesk();
	const host = useHost();
	const file = index.file.get(path)!;
	// Held once shown: read by now, the new edits stay marked until one leaves.
	const news = useRef<string>(undefined);
	const now = since.get(path);
	if (states.get(path) === "changed" && now?.from) news.current = now.from;
	const [whole, setWhole] = useState(false);
	const from = whole ? undefined : news.current;
	const key = `${review.place} ${path} ${file.old}..${file.now} ${from ?? ""}`;
	const [, loaded] = useState(0);
	const [failed, setFailed] = useState<string>();
	const load = useCallback(() => {
		if (texts.has(key)) return;
		let stale = false;
		setFailed(undefined);
		host.files(review.id, path, from).then(
			(both) => {
				texts.set(key, both);
				if (!stale) loaded((n) => n + 1);
			},
			(error: Error) => !stale && setFailed(error.message.replace(/^gneiss: /, "")),
		);
		return () => void (stale = true);
	}, [key, host.files, review.id, path, from]);
	useEffect(() => load(), [load]);
	const text = texts.get(key);
	const gone = file.change === "removed";
	const shown = useMemo(() => {
		if (!text) return undefined;
		if (text.old.length + text.new.length > LARGE) return "It is too long to be shown as a document.";
		const [was, is] = [blocksOf(text.old), blocksOf(text.new)];
		if (!was || !is) return "Its lines can’t be told apart once it is rendered.";
		const plain = (blocks: Block[]) => blocks.map((block): Diff => ({ state: "same", block }));
		// All of it is new, or gone: to mark every word would say nothing.
		const diffs = gone ? plain(was) : text.old.trim() ? diffBlocks(was, is) : plain(is);
		return { was, is, diffs };
	}, [text, gone]);

	const mine = useMemo(() => {
		const base = from ?? file.old;
		return notes.filter(
			({ anchor: a }) =>
				a.kind === "lines" && a.path === path && (a.side === "new" || !a.content || a.content === base),
		) as (Note & { anchor: Lines })[];
	}, [notes, path, from, file.old]);
	const { marks, under } = useMemo(() => {
		const marks = new Map<Block, Mark[]>();
		const under = new Map<number, string[]>();
		if (typeof shown !== "object") return { marks, under };
		for (const { id, anchor, settled } of mine) {
			const old = anchor.side === "old";
			if (anchor.words && !settled)
				for (const [block, [a, b]] of locate(old ? shown.was : shown.is, { ...anchor, words: anchor.words }) ?? [])
					marks.set(block, [...(marks.get(block) ?? []), { from: a, to: b, note: id }]);
			const holds = (d: Diff) => (old === (gone || d.state === "removed") ? d.block : old ? d.was : undefined);
			const at = shown.diffs.findLastIndex((d) => (holds(d)?.line ?? Number.POSITIVE_INFINITY) <= anchor.endLine);
			under.set(Math.max(0, at), [...(under.get(Math.max(0, at)) ?? []), id]);
		}
		return { marks, under };
	}, [shown, mine, gone]);

	const page = useRef<HTMLDivElement>(null);
	const edits = () =>
		[...(page.current?.querySelectorAll<HTMLElement>("[data-d]") ?? [])].filter(
			(e) => !e.parentElement?.closest("[data-d]"),
		);
	const [count, setCount] = useState(0);
	const [edit, setEdit] = useState(-1);
	// biome-ignore lint: when what is shown is another
	useLayoutEffect(() => {
		setCount(edits().length);
		setEdit(-1);
	}, [shown]);
	const next = () => {
		const all = edits();
		const to = (edit + 1) % all.length;
		setEdit(to);
		all[to]!.scrollIntoView({ block: "center" });
	};

	// Turned or left and come back to, one is where one was.
	const place = `${review.place} ${path}`;
	const pieces = () => [...(page.current?.querySelectorAll<HTMLElement>(":scope > .piece") ?? [])];
	// biome-ignore lint: once, as it is there
	useLayoutEffect(() => {
		const was = places.get(place);
		const piece = was && pieces()[was.block];
		if (piece) page.current!.scrollTop = piece.offsetTop + was.through * piece.offsetHeight;
	}, [typeof shown === "object"]);
	const held = () => {
		const top = page.current!.scrollTop;
		const all = pieces();
		const block = all.findIndex((p) => p.offsetTop + p.offsetHeight > top);
		if (block >= 0) places.set(place, { block, through: (top - all[block]!.offsetTop) / all[block]!.offsetHeight });
	};
	// A note one comes to from elsewhere.
	// biome-ignore lint: `jump` says when
	useEffect(() => {
		if (!openNote || typeof shown !== "object") return;
		const at = page.current?.querySelector(`[data-note="${CSS.escape(openNote)}"]`);
		at?.scrollIntoView({ block: "start" });
		if (at) page.current!.scrollTop -= 60;
	}, [view.jump, typeof shown === "object"]);

	const [chosen, setChosen] = useState<Chosen>();
	const [address, setAddress] = useState<string>();
	const barred = useRef(false);
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const look = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				const selection = document.getSelection();
				const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
				if (!range || range.collapsed || !page.current?.contains(range.commonAncestorContainer)) {
					// A press on the bar may take the selection away before it is a click.
					if (!barred.current) setChosen((c) => (c && "tapped" in c ? c : undefined));
					return;
				}
				setAddress(undefined);
				setChosen(chosenIn(page.current, range));
			}, 180);
		};
		document.addEventListener("selectionchange", look);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("selectionchange", look);
		};
	}, []);
	const drop = () => {
		setChosen(undefined);
		setAddress(undefined);
		document.getSelection()?.removeAllRanges();
	};
	const add = () => {
		if (!chosen || !text) return;
		const { side, line, endLine, words, nth } = chosen;
		const source = (side === "old" ? text.old : text.new).split("\n");
		annotate({
			...{ kind: "lines", part: index.partOf.get(path)!, path, side, line, endLine },
			quote: `${source.slice(line - 1, endLine).join("\n")}\n`,
			...(words ? { words, ...(nth ? { nth } : {}) } : {}),
			...(side === "old" && from ? { content: from } : {}),
		});
		drop();
	};
	const follow = (to: string) => {
		if (to.startsWith("#")) {
			const slug = (s: string) =>
				s
					.toLowerCase()
					.replace(/[^\p{L}\p{N}\s_-]/gu, "")
					.trim()
					.replace(/\s/g, "-");
			const name = unescaped(to.slice(1)).toLowerCase();
			const heads = [...(page.current?.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6") ?? [])];
			heads.find((h) => slug(textOf(h)) === name)?.scrollIntoView({ block: "start" });
			return;
		}
		const other = reached(path, to);
		if (other && index.file.has(other)) return open(other);
		setChosen(undefined);
		setAddress(to);
	};

	let inner: ReactNode;
	if (failed)
		inner = (
			<p className="aside">
				It could not be read: {failed}{" "}
				<button type="button" className="redraw" onClick={load}>
					Try again
				</button>
			</p>
		);
	else if (!shown) inner = <p className="aside">Reading the document…</p>;
	else if (typeof shown === "string")
		inner = (
			<p className="aside">
				{shown}{" "}
				<button type="button" className="redraw" onClick={() => go({ path, tab: "code", symbol: undefined })}>
					Show the source
				</button>
			</p>
		);
	else
		inner = (
			<>
				{gone && <p className="aside">This document is deleted. It said:</p>}
				{!gone && count === 0 && text!.old.trim() && text!.old !== text!.new && (
					<p className="aside">Only empty lines or spaces changed.</p>
				)}
				{!gone && !text!.old.trim() && <p className="aside">A new document.</p>}
				{shown.diffs.map((d, i) => (
					// biome-ignore lint: a piece is its place in the document
					<div className="piece" key={i}>
						<Piece html={htmlOf(d, marks, gone)} />
						{under.get(i)?.map((id) => (
							<div className="chip" key={id} data-note={id}>
								<Thread id={id} open={false} inline />
							</div>
						))}
					</div>
				))}
			</>
		);

	return (
		<>
			<div className="doctop">
				<Ring state={states.get(path)!} />
				<b title={path}>{path.split("/").at(-1)}</b>
				<Count add={(from && now ? now : file).add} del={(from && now ? now : file).del} />
				{news.current && (
					<button type="button" className="redraw" onClick={() => setWhole(!whole)}>
						{whole ? "Only new ones" : "All changes"}
					</button>
				)}
				<span className="gap" />
				{count > 0 && (
					<button type="button" className="quiet" onClick={next}>
						{edit < 0 ? `${count} ${count === 1 ? "change" : "changes"}` : `${edit + 1} of ${count}`} ↓
					</button>
				)}
				<label className="readbox">
					<input type="checkbox" checked={read.has(path)} onChange={(e) => markRead([path], e.target.checked)} />
					Read
				</label>
			</div>
			<div className="pick">
				<div
					className="page"
					ref={page}
					onScroll={held}
					onKeyDown={(e) => {
						const link = (e.target as Element).closest<HTMLElement>("a[data-to]");
						if (link && e.key === "Enter") follow(link.dataset.to!);
					}}
					onClick={(e) => {
						const at = e.target as Element;
						if (at.closest(".chip") || !document.getSelection()?.isCollapsed) return;
						const note = at.closest<HTMLElement>("mark[data-note]");
						const link = at.closest<HTMLElement>("a[data-to]");
						if (link) return follow(link.dataset.to!);
						if (note) return setOpenNote(note.dataset.note);
						setAddress(undefined);
						// A finger takes the whole paragraph, item, row or line, and a second one all up to there.
						const leaf = at.closest<HTMLElement>("[data-leaf]");
						if (!TOUCH() || !leaf) return setChosen(undefined);
						setChosen((c) => tapped(page.current!, leaf, c));
					}}
				>
					{inner}
				</div>
				{(chosen || address) && (
					<div
						className="picked"
						onPointerDown={() => {
							barred.current = true;
							setTimeout(() => (barred.current = false), 800);
						}}
					>
						<span className="what">
							{address ?? (chosen!.words ? `“${brief(chosen!.words)}”` : "These paragraphs")}
						</span>
						<button type="button" onClick={drop}>
							Cancel
						</button>
						{address ? (
							/^https?:\/\//i.test(address) && (
								<button
									type="button"
									className="main"
									onClick={() => window.open(address, "_blank", "noopener,noreferrer")}
								>
									Open
								</button>
							)
						) : (
							<button type="button" className="main" onClick={add}>
								Add note
							</button>
						)}
					</div>
				)}
			</div>
		</>
	);
}

/** Made of escaped text in `htmlOf`. */
const Piece = memo(function Piece({ html }: { html: string }) {
	// biome-ignore lint: as above
	return <div dangerouslySetInnerHTML={{ __html: html }} />;
});

const brief = (words: string) => (words.length > 60 ? `${words.slice(0, 58).trimEnd()}…` : words);
const unescaped = (text: string) => {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
};
/** The file a link in a document leads to, by its path in the repository. */
function reached(from: string, to: string): string | undefined {
	if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(to)) return undefined;
	const path = unescaped(to.split(/[?#]/)[0]!);
	const out = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
	for (const step of path.split("/")) {
		if (step === "..") out.pop();
		else if (step && step !== ".") out.push(step);
	}
	return out.join("/");
}

/** What one reads of a leaf as the model has it: without what is struck or said about it, and a line between cells. */
function walked(leaf: Element, until?: { node: Node; offset: number }): string {
	let out = "";
	let over = false;
	const walk = (node: Node) => {
		if (over) return;
		const here = until?.node === node;
		if (node.nodeType === Node.TEXT_NODE) {
			const data = (node as Text).data;
			out += here ? data.slice(0, until!.offset) : data;
			over = here;
			return;
		}
		if (node instanceof Element && node.matches("del, small.hidden")) {
			over = until !== undefined && node.contains(until.node);
			return;
		}
		if (node instanceof Element && node.matches("td, th") && node.previousElementSibling) out += "\n";
		[...node.childNodes].forEach((kid, i) => {
			if (here && i >= until!.offset) over = true;
			walk(kid);
		});
		if (here) over = true;
	};
	walk(leaf);
	return out;
}
const textOf = (leaf: Element) => walked(leaf).replace(/\u200b/g, "");
const linesOf = (leaf: HTMLElement) => leaf.dataset.l!.split("-").map(Number) as [number, number];
const leavesOf = (page: HTMLElement) => [...page.querySelectorAll<HTMLElement>("[data-leaf]")];

function chosenOf(page: HTMLElement, parts: { leaf: HTMLElement; from: number; to: number }[]): Chosen | undefined {
	const side = parts[0]?.leaf.dataset.s as Chosen["side"] | undefined;
	const own = parts.filter((p) => p.leaf.dataset.s === side);
	if (!side || !own.length) return undefined;
	const line = Math.min(...own.map((p) => linesOf(p.leaf)[0]));
	const endLine = Math.max(...own.map((p) => linesOf(p.leaf)[1]));
	const words = own
		.map((p) => textOf(p.leaf).slice(p.from, p.to))
		.join("\n")
		.trim();
	if (!words || words.length > LONG) return words ? { side, line, endLine } : undefined;
	const beside = leavesOf(page).filter((l) => {
		const [a, b] = linesOf(l);
		return l.dataset.s === side && b >= line && a <= endLine;
	});
	const before = beside.slice(0, beside.indexOf(own[0]!.leaf)).map(textOf);
	const nth = occurrences([...before, textOf(own[0]!.leaf).slice(0, own[0]!.from)].join("\n"), words);
	return { side, line, endLine, words, nth };
}
/** What is selected, in whole words. */
function chosenIn(page: HTMLElement, range: Range): Chosen | undefined {
	const letter = /[\p{L}\p{N}_]/u;
	const parts = leavesOf(page).flatMap((leaf) => {
		if (!range.intersectsNode(leaf)) return [];
		const text = textOf(leaf);
		const at = (node: Node, offset: number) => walked(leaf, { node, offset }).replace(/\u200b/g, "").length;
		let from = leaf.contains(range.startContainer) ? at(range.startContainer, range.startOffset) : 0;
		let to = leaf.contains(range.endContainer) ? at(range.endContainer, range.endOffset) : text.length;
		if (!text.slice(from, to).trim()) return [];
		while (from > 0 && letter.test(text[from]!) && letter.test(text[from - 1]!)) from--;
		while (to < text.length && letter.test(text[to - 1]!) && letter.test(text[to]!)) to++;
		return [{ leaf, from, to }];
	});
	return chosenOf(page, parts);
}
function tapped(page: HTMLElement, leaf: HTMLElement, before: Chosen | undefined): Chosen | undefined {
	const all = leavesOf(page).filter((l) => l.dataset.s === leaf.dataset.s);
	const own = all.filter((l) => {
		if (l === leaf) return true;
		if (!before || before.side !== leaf.dataset.s) return false;
		const [a, b] = linesOf(l);
		const [c, d] = linesOf(leaf);
		return b >= Math.min(before.line, c) && a <= Math.max(before.endLine, d);
	});
	const found = chosenOf(
		page,
		own.map((l) => ({ leaf: l, from: 0, to: textOf(l).length })),
	);
	return found && ({ ...found, tapped: true } as Chosen);
}

export const documentsOf = (paths: string[]) => paths.filter(isDocument);
