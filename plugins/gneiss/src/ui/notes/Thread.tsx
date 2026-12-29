import { useEffect, useRef, useState } from "react";
import type { Anchor } from "../../model/marks.ts";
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

export function Thread({ id, open, inline }: { id: string; open: boolean; inline?: boolean }) {
	const { atlas, index, notes, writing, say, dropNote, setOpenNote, review } = useDesk();
	const { who } = useHost();
	const note = notes.find((n) => n.id === id);
	const [text, setText] = useState("");
	const box = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		// On a touch screen the keyboard would cover half of what there is to read.
		if (open && matchMedia("(hover: hover)").matches) box.current?.focus({ preventScroll: true });
	}, [open]);
	if (!note) return null;
	const live = writing.get(id);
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
						className="quiet"
						onClick={() => {
							dropNote(id);
							setOpenNote(undefined);
						}}
					>
						Remove
					</button>
				)}
				<button type="button" className="quiet" onClick={() => setOpenNote(undefined)}>
					Close
				</button>
			</div>
			<div className="said">
				{note.messages.map((m, i) => (
					// biome-ignore lint: messages are only ever added
					<div key={i} data-by={m.by}>
						{m.by === "me" ? m.text : <Prose text={m.text} />}
					</div>
				))}
				{waiting && (
					<div data-by="model">{live ? <Prose text={live} /> : <span className="reading">{who} has it</span>}</div>
				)}
			</div>
			{live === undefined && (
				<form
					onSubmit={(e) => {
						e.preventDefault();
						send("ask");
					}}
				>
					<textarea
						ref={box}
						rows={2}
						value={text}
						placeholder="Ask, or leave a note"
						onChange={(e) => setText(e.target.value)}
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
