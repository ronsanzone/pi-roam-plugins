import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Anchor, Note } from "../../model/marks.ts";
import type { Atlas } from "../../model/types.ts";
import { Prose } from "../bits.tsx";
import { useHost } from "../host.ts";
import { homeOf, type Index, useDesk } from "../state.tsx";

export function about(anchor: Anchor, atlas: Atlas, index: Index): string {
	const part = index.part.get(anchor.part)?.name ?? "A part of an earlier map";
	switch (anchor.kind) {
		case "part":
			return part;
		case "link":
			return `${part} → ${index.part.get(anchor.to)?.name}`;
		case "symbol":
			return anchor.symbol.split("#")[1]!;
		case "step":
			return `${atlas.flows.find((f) => f.id === anchor.flow)?.name ?? "A flow of an earlier map"}, step ${anchor.step + 1}`;
		case "lines":
			return `${anchor.path.split("/").at(-1)}:${anchor.line}${anchor.endLine > anchor.line ? `–${anchor.endLine}` : ""}`;
	}
}

/** What is written and not sent, and where one was in a thread, by what the note is about: closed and opened, both are back. */
const unsent = new Map<string, string>();
const places = new Map<string, { count: number; at: Place }>();
/** A piece of the thread and how far through it the top edge is: it holds when the lines break elsewhere. */
interface Place {
	piece: number;
	through: number;
}
const PIECES = "[data-by], p, li, pre, tr, h3, h4, blockquote";

/** What was said, in one scroller, which opens at the first line of the newest answer and keeps its place at any size. */
function Said({ note, name, children }: { note: Note; name: string; children: ReactNode }) {
	const root = useRef<HTMLDivElement>(null);
	const at = useRef<Place>(undefined);
	const count = note.messages.length;
	const go = (place: Place) => {
		const el = root.current!;
		const piece = el.querySelectorAll<HTMLElement>(PIECES)[place.piece];
		if (!piece) return;
		const box = piece.getBoundingClientRect();
		el.scrollTop += box.top + box.height * place.through - el.getBoundingClientRect().top;
		put.current = el.scrollTop;
	};
	/** Where we scrolled to, and the size it was for: only what a person scrolls is a place to keep. */
	const put = useRef(-1);
	const size = useRef("");
	const sizeNow = () => `${root.current!.clientWidth} ${root.current!.clientHeight}`;
	const look = () => {
		const el = root.current!;
		if (!el.clientHeight || sizeNow() !== size.current || Math.abs(el.scrollTop - put.current) < 2) return;
		put.current = -1;
		const top = el.getBoundingClientRect().top;
		const all = [...el.querySelectorAll<HTMLElement>(PIECES)];
		// The innermost piece the top edge is in, else the first below it.
		const inside = all.findLastIndex((p) => {
			const box = p.getBoundingClientRect();
			return box.top <= top + 1 && box.bottom > top + 1;
		});
		const piece = inside >= 0 ? inside : all.findIndex((p) => p.getBoundingClientRect().top > top);
		if (piece < 0) return;
		const box = all[piece]!.getBoundingClientRect();
		at.current = { piece, through: inside >= 0 ? (top - box.top) / Math.max(1, box.height) : 0 };
		places.set(name, { count, at: at.current });
	};
	// biome-ignore lint: when it opens, and when something is said
	useLayoutEffect(() => {
		const before = places.get(name);
		const el = root.current!;
		if (before?.count === count) {
			at.current = before.at;
			go(before.at);
			return;
		}
		// The newest, from its first line.
		const pieces = [...el.querySelectorAll<HTMLElement>(PIECES)];
		const said = pieces.filter((p) => p.parentElement === el);
		const piece = pieces.indexOf(said[count - 1]!);
		if (piece < 0) return;
		at.current = { piece, through: 0 };
		places.set(name, { count, at: at.current });
		go(at.current);
	}, [count, name]);
	// biome-ignore lint: once, for as long as it is there
	useEffect(() => {
		const watch = new ResizeObserver(() => {
			size.current = sizeNow();
			if (at.current) go(at.current);
		});
		watch.observe(root.current!);
		return () => watch.disconnect();
	}, []);
	return (
		<div className="said" ref={root} onScroll={look}>
			{children}
		</div>
	);
}

/** `tool`: what there is beside Close. */
export function Thread({ id, open, inline, tool }: { id: string; open: boolean; inline?: boolean; tool?: ReactNode }) {
	const { atlas, index, notes, writing, say, dropNote, setOpenNote, review } = useDesk();
	const { who } = useHost();
	const note = notes.find((n) => n.id === id);
	const name = `${review.place} ${JSON.stringify(note?.anchor)}`;
	const [text, write] = useState(() => unsent.get(name) ?? "");
	const setText = (to: string) => {
		write(to);
		to ? unsent.set(name, to) : unsent.delete(name);
	};
	const [used, setUsed] = useState(false);
	const box = useRef<HTMLTextAreaElement>(null);
	const live = writing.get(id);
	useEffect(() => {
		// On a touch screen the keyboard would cover half of what there is to read.
		if (open && matchMedia("(hover: hover)").matches) box.current?.focus({ preventScroll: true });
	}, [open]);
	// As high as what is in it, up to what the styles allow; turned on its side, the words break elsewhere.
	const fit = () => {
		const el = box.current;
		if (!el) return;
		el.style.height = "auto";
		const most = Math.min(220, el.closest(".gneiss")!.clientHeight * 0.36);
		if (el.scrollHeight)
			el.style.height = `${Math.max(36, Math.min(most, el.scrollHeight + el.offsetHeight - el.clientHeight))}px`;
	};
	// biome-ignore lint: when the words change
	useLayoutEffect(fit, [text]);
	const asking = live === undefined;
	// biome-ignore lint: for as long as the field is there
	useEffect(() => {
		if (!box.current) return;
		let wide = 0;
		const watch = new ResizeObserver(([entry]) => {
			if (entry!.contentRect.width === wide) return;
			wide = entry!.contentRect.width;
			fit();
		});
		watch.observe(box.current);
		return () => watch.disconnect();
	}, [asking, open]);
	if (!note) return null;
	const waiting = note.messages.at(-1)?.asked !== undefined;
	const send = (asked?: "ask" | "edit") => {
		if (!text.trim()) return;
		say(id, text.trim(), asked);
		setText("");
	};
	if (inline && !open && note.messages.length) {
		return (
			<button type="button" className="thread shut" onClick={() => setOpenNote(id)}>
				{note.messages[0]!.text}{" "}
				<em>{waiting ? `${who} has it` : note.messages.length > 1 ? `${note.messages.length - 1} more` : ""}</em>
			</button>
		);
	}
	return (
		<div className="thread" data-inline={inline || undefined}>
			<div className="head">
				<b>{about(note.anchor, atlas, index)}</b>
				{note.messages.length > 0 && (
					<button
						type="button"
						className="quiet drop"
						onClick={() => {
							dropNote(id);
							setOpenNote(undefined);
						}}
					>
						Remove
					</button>
				)}
				{tool}
				<button type="button" className="quiet" onClick={() => setOpenNote(undefined)}>
					Close
				</button>
			</div>
			<Said note={note} name={name}>
				{note.messages.map((m, i) => (
					// biome-ignore lint: messages are only ever added
					<div key={i} data-by={m.by}>
						{m.by === "me" ? m.text : <Prose text={m.text} />}
					</div>
				))}
				{waiting && (
					<div data-by="model">{live ? <Prose text={live} /> : <span className="reading">{who} has it</span>}</div>
				)}
			</Said>
			{live === undefined && (
				<form
					data-used={used || text !== "" || !note.messages.length || undefined}
					onSubmit={(e) => {
						e.preventDefault();
						send("ask");
					}}
				>
					<textarea
						ref={box}
						rows={1}
						value={text}
						placeholder="Ask, or leave a note"
						onChange={(e) => setText(e.target.value)}
						onFocus={() => setUsed(true)}
						// Not at once: a press on a button below would miss it.
						onBlur={() => setTimeout(() => document.activeElement !== box.current && setUsed(false), 250)}
						onKeyDown={(e) => {
							e.stopPropagation();
							if (e.key === "Enter" && !e.shiftKey) {
								e.preventDefault();
								send(e.metaKey || e.ctrlKey ? undefined : "ask");
							}
							if (e.key === "Escape") setOpenNote(undefined);
						}}
					/>
					<div>
						<button type="button" onClick={() => send()}>
							Save note
						</button>
						{review.source.head === null && (
							<button type="button" onClick={() => send("edit")}>
								Change it
							</button>
						)}
						<button type="submit" className="main">
							Ask
						</button>
					</div>
				</form>
			)}
		</div>
	);
}

export function Tray({ close }: { close(): void }) {
	const { atlas, index, notes, setOpenNote, go, review } = useDesk();
	const [copied, setCopied] = useState(false);
	const kept = notes.filter((n) => n.messages.length);
	const copy = async () => {
		const lines = kept.map((n) => {
			const at =
				n.anchor.kind === "lines"
					? `${n.anchor.path}:${n.anchor.line}-${n.anchor.endLine}\n> ${n.anchor.quote.trimEnd().replaceAll("\n", "\n> ")}`
					: n.anchor.kind === "symbol"
						? n.anchor.symbol
						: about(n.anchor, atlas, index);
			return `## ${at}\n${n.messages.map((m) => (m.by === "me" ? m.text : `(answered: ${m.text})`)).join("\n\n")}`;
		});
		await navigator.clipboard.writeText(`Review notes on ${review.source.label}\n\n${lines.join("\n\n")}`);
		setCopied(true);
	};
	return (
		<div className="tray">
			<div className="head">
				<b>Notes</b>
				<button type="button" className="quiet" onClick={close}>
					Close
				</button>
			</div>
			{kept.length === 0 && <p>Point at a part, a link, a step or a line to leave one.</p>}
			{kept.map((n) => (
				<button
					type="button"
					key={n.id}
					className="row"
					onClick={() => {
						const a = n.anchor;
						go({
							part: a.kind === "step" ? undefined : homeOf(a, index),
							...(a.kind === "lines" && index.file.has(a.path)
								? { path: a.path, symbol: undefined, tab: "code" }
								: {}),
							...(a.kind === "step" && atlas.flows.some((f) => f.id === a.flow)
								? { flow: a.flow, step: a.step }
								: {}),
						});
						setOpenNote(n.id);
						close();
					}}
				>
					<b>{about(n.anchor, atlas, index)}</b>
					<span>{n.messages[0]!.text}</span>
				</button>
			))}
			{kept.length > 0 && (
				<button type="button" className="main" onClick={copy}>
					{copied ? "Copied" : "Copy all for an agent"}
				</button>
			)}
		</div>
	);
}
