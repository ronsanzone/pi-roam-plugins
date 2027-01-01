import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Loop } from "../../model/loop.ts";
import { type Anchor, type Claim, type Note, stateOf } from "../../model/marks.ts";
import type { Atlas } from "../../model/types.ts";
import { Prose } from "../bits.tsx";
import { FindsButton } from "../Findings.tsx";
import { ReachButton } from "../Reach.tsx";
import { homeOf, type Index, useDesk } from "../state.tsx";
import { begun, type, typed, typedName } from "../words.ts";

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

/** Where one was in a thread: closed and opened, one is there again. */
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

/** Where a note stands, in two words, and whether it wants a look. */
export function standing(note: Note, loop: Loop | undefined): { says: string; look?: true; warn?: true } {
	const claim = note.messages.findLast((m) => m.claim)?.claim;
	switch (stateOf(note)) {
		case "draft":
			return { says: note.going ? "Not sure it arrived" : "Goes with this round" };
		case "kept":
			return { says: "Kept for yourself" };
		case "asked":
			return { says: "Asked" };
		case "sent": {
			const round = note.messages.at(-1)!.round!;
			return loop?.ready && loop.ready.round > round
				? { says: "No answer yet", look: true }
				: { says: "With the agent" };
		}
		case "settled":
			return { says: "Settled" };
		case "back":
			if (note.messages.at(-1)!.claim === undefined) return { says: "Answered", look: true };
			if (claim!.did === "answered") return { says: "Answered", look: true };
			if (claim!.did === "not_done") return { says: "Not done", look: true };
			return claim!.seen === "none" ? { says: "Check", look: true, warn: true } : { says: "Fixed", look: true };
	}
}
/** What git shows of an agent's word, where that is not what it says. */
function Seen({ claim }: { claim: Claim }) {
	const { index, open } = useDesk();
	const said =
		claim.seen === "none"
			? "It says fixed, and nothing changed there."
			: claim.seen === "near"
				? "Something changed here, and nothing where it points."
				: claim.seen === "elsewhere"
					? "The edit is somewhere else:"
					: claim.seen === "unknown"
						? "What you sent back is gone, so this can’t be checked."
						: undefined;
	const places = claim.seen === "none" ? [] : claim.at.filter((s) => index.file.has(s.path));
	if (!said && !places.length) return null;
	return (
		<p className="seen" data-warn={claim.seen === "none" || undefined}>
			{said}{" "}
			{places.slice(0, 4).map((s) => (
				<button type="button" className="redraw" key={`${s.path}:${s.line}`} onClick={() => open(s.path)}>
					{s.path.split("/").at(-1)}
					{s.endLine < 1e8 ? `:${s.line}` : ""}
				</button>
			))}
		</p>
	);
}

/** `tool`: what there is beside Close. */
export function Thread({ id, open, inline, tool }: { id: string; open: boolean; inline?: boolean; tool?: ReactNode }) {
	const { atlas, index, notes, followed, loop, write, ask, change, nameOf, setOpenNote } = useDesk();
	const note = notes.find((n) => n.id === id);
	const name = nameOf(id);
	const [text, put] = useState(() => typed(name));
	const setText = (to: string) => {
		put(to);
		type(name, to, note?.anchor);
	};
	// biome-ignore lint: what could not be saved is there again as it opens
	useEffect(() => {
		if (open) put(typed(name));
	}, [open]);
	const [editing, setEditing] = useState(false);
	const [failed, setFailed] = useState<string>();
	const [asking, setAsking] = useState(false);
	const [was, setWas] = useState(false);
	const [used, setUsed] = useState(false);
	const box = useRef<HTMLTextAreaElement>(null);
	const state = note && stateOf(note);
	// What goes with this round is changed where it stands: there is one thing one says next.
	const writes = state !== undefined && (editing || (state !== "draft" && state !== "sent" && state !== "asked"));
	const fresh = note?.messages.length === 0;
	useEffect(() => {
		// On a touch screen the keyboard would cover half of what there is to read; where there is nothing yet, one writes.
		if (open && (fresh || editing || matchMedia("(hover: hover)").matches))
			box.current?.focus({ preventScroll: true });
	}, [open, fresh, editing]);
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
	useLayoutEffect(fit, [text, writes]);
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
	}, [writes, open]);
	if (!note) return null;
	const { says, warn, look } = standing(note, loop);
	// Written over the code, it isn't in it yet.
	if (inline && !open && fresh) return null;
	if (inline && !open)
		return (
			<button
				type="button"
				className="thread shut"
				data-settled={state === "settled" || undefined}
				onClick={() => setOpenNote(id)}
			>
				<span>{note.messages[0]!.text}</span>{" "}
				<em data-warn={warn} data-look={look}>
					{says}
				</em>
			</button>
		);
	const add = () => {
		if (!text.trim()) return;
		write(id, text.trim());
		put("");
		setEditing(false);
		if (fresh) setOpenNote(undefined);
	};
	const send = (words?: string) => {
		setFailed(undefined);
		setAsking(true);
		if (words !== undefined) put("");
		setEditing(false);
		ask(id, words)
			.catch((error: Error) => {
				setFailed(error.message);
				// Still there where it was not even written down.
				put(typed(name));
			})
			.finally(() => setAsking(false));
	};
	const at = followed[id];
	const { anchor } = note;
	return (
		<div className="thread" data-inline={inline || undefined}>
			<div className="head">
				<b>{about(anchor, atlas, index)}</b>
				{!fresh && (
					<em data-warn={warn} data-look={look}>
						{says}
					</em>
				)}
				{tool}
				<button type="button" className="quiet" onClick={() => setOpenNote(undefined)}>
					Close
				</button>
			</div>
			<Said note={note} name={name}>
				{anchor.kind === "lines" && anchor.words && (
					<div className="lines">
						{at?.rewritten && <p>These words were rewritten. They were:</p>}
						<blockquote>{anchor.words}</blockquote>
					</div>
				)}
				{anchor.kind === "lines" &&
					!anchor.words &&
					(!inline || at?.state === "edited" || at?.state === "gone") && (
						<div className="lines">
							{at?.state === "gone" ? (
								<p>These lines are gone. They were:</p>
							) : at?.state === "edited" ? (
								<button type="button" className="redraw" onClick={() => setWas(!was)}>
									{was ? "Hide what it was about" : "These lines changed. Show what it was about"}
								</button>
							) : null}
							{(at?.state !== "edited" || was) && (
								<pre>
									{anchor.quote
										.trimEnd()
										.split("\n")
										.slice(0, fresh ? 5 : 12)
										.join("\n")}
								</pre>
							)}
						</div>
					)}
				{note.messages.map((m, i) => (
					// biome-ignore lint: messages are only ever added
					<div key={i} data-by={m.by} data-unsent={m.unsent}>
						{m.by === "me" ? m.text : <Prose text={m.text} />}
						{m.claim && <Seen claim={m.claim} />}
					</div>
				))}
				{(state === "asked" || asking) && (
					<div data-by="model">
						<span className="reading">{asking ? "Sending" : "The agent has it"}</span>
					</div>
				)}
				{failed && <p className="failed">Not sent: {failed}</p>}
			</Said>
			{writes ? (
				<form
					data-used={used || text !== "" || fresh || undefined}
					onSubmit={(e) => {
						e.preventDefault();
						add();
					}}
				>
					<textarea
						ref={box}
						rows={1}
						value={text}
						placeholder={fresh ? "Say what should change, or ask" : "Write back"}
						aria-label="Your words"
						onChange={(e) => setText(e.target.value)}
						onFocus={() => setUsed(true)}
						// Not at once: a press on a button below would miss it.
						onBlur={() => setTimeout(() => document.activeElement !== box.current && setUsed(false), 250)}
						onKeyDown={(e) => {
							e.stopPropagation();
							if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
								e.preventDefault();
								add();
							}
							if (e.key === "Escape") setOpenNote(undefined);
						}}
					/>
					<div>
						<button type="button" disabled={!text.trim() || asking} onClick={() => send(text.trim())}>
							Ask now
						</button>
						<button type="submit" className="main" disabled={!text.trim()}>
							{fresh ? "Add note" : "Add"}
						</button>
					</div>
				</form>
			) : null}
			{!fresh && !text && !editing && (
				<div className="choices">
					{state === "draft" && note.going && !asking && (
						<button type="button" className="main" onClick={() => send()}>
							Send it again
						</button>
					)}
					{state === "draft" && !note.going && (
						<>
							<button
								type="button"
								onClick={() => {
									setText(note.messages.at(-1)!.text);
									setEditing(true);
								}}
							>
								Edit
							</button>
							<button type="button" disabled={asking} onClick={() => send()}>
								Ask now
							</button>
							<button
								type="button"
								onClick={() => {
									change({ do: "unwrite", note: id });
									if (note.messages.length === 1) setOpenNote(undefined);
								}}
							>
								Take out
							</button>
						</>
					)}
					{state === "kept" && (
						<button type="button" onClick={() => change({ do: "join", note: id })}>
							Add to this round
						</button>
					)}
					{(state === "kept" || state === "settled") && (
						<button
							type="button"
							onClick={() => {
								change({ do: "drop", note: id });
								setOpenNote(undefined);
							}}
						>
							Remove
						</button>
					)}
					{state === "settled" && (
						<button type="button" onClick={() => change({ do: "settle", note: id, on: false })}>
							Open again
						</button>
					)}
					{(state === "back" || state === "sent" || state === "asked") && (
						<button
							type="button"
							className={state === "back" ? "main" : ""}
							onClick={() => {
								change({ do: "settle", note: id, on: true });
								setOpenNote(undefined);
							}}
						>
							Settle
						</button>
					)}
				</div>
			)}
		</div>
	);
}

/** All notes, what wants a look first. */
export function Tray({ close }: { close(): void }) {
	const { atlas, index, notes, loop, annotate, setOpenNote, go, review } = useDesk();
	const order = { back: 0, draft: 1, sent: 2, asked: 2, kept: 3, settled: 4 };
	const kept = notes.filter((n) => n.messages.length).sort((a, b) => order[stateOf(a)] - order[stateOf(b)]);
	const names = new Set(notes.map((n) => typedName(review.place, n.anchor)));
	const halves = begun(review.place).filter((b) => !names.has(b.name));
	const lead = (a: Anchor) =>
		go({
			part: a.kind === "step" ? undefined : homeOf(a, index),
			...(a.kind === "lines" && index.file.has(a.path)
				? { path: a.path, symbol: undefined, tab: a.words ? "doc" : "code" }
				: {}),
			...(a.kind === "step" && atlas.flows.some((f) => f.id === a.flow) ? { flow: a.flow, step: a.step } : {}),
		});
	return (
		<div className="tray">
			<div className="head">
				<b>Notes</b>
				<button type="button" className="quiet" onClick={close}>
					Close
				</button>
			</div>
			<p className="to-finds">
				<FindsButton main={false} /> <ReachButton />
			</p>
			{kept.length + halves.length === 0 && (
				<p>None yet. Choose line numbers, or press Note on a part or a function.</p>
			)}
			{halves.map(({ name, typed }) => (
				<button
					type="button"
					key={name}
					className="row"
					onClick={() => {
						lead(typed.anchor);
						annotate(typed.anchor);
						close();
					}}
				>
					<b>{about(typed.anchor, atlas, index)}</b>
					<em>Not added yet</em>
					<span>{typed.text}</span>
				</button>
			))}
			{kept.map((n) => {
				const { says, warn, look } = standing(n, loop);
				return (
					<button
						type="button"
						key={n.id}
						className="row"
						data-settled={stateOf(n) === "settled" || undefined}
						onClick={() => {
							lead(n.anchor);
							setOpenNote(n.id);
							close();
						}}
					>
						<b>{about(n.anchor, atlas, index)}</b>
						<em data-warn={warn} data-look={look}>
							{says}
						</em>
						<span>{n.messages[0]!.text}</span>
					</button>
				);
			})}
		</div>
	);
}
