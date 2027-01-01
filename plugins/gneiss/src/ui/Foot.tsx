import { useEffect, useMemo, useState } from "react";
import { stateOf } from "../model/marks.ts";
import { toRead } from "../model/order.ts";
import { num } from "./bits.tsx";
import { useDesk } from "./state.tsx";
import { partsOf } from "./tour/Tour.tsx";

/** Along the bottom: how far one is, what changed since, and what to read next. */
/** `only` the news: the tour has a bar of its own. */
export function Foot({ only, tray, finish }: { only: boolean; tray(): void; finish(): void }) {
	const { review, atlas, index, view, go, read, states, tour, newer, show, notes, drafts, loop, to, working } =
		useDesk();
	const { again, nudge, showRound, trouble, forget, annotate, setOpenNote } = useDesk();
	const { files } = review.facts;
	// A large change takes seconds to read again.
	const [showing, setShowing] = useState(false);
	const [failed, setFailed] = useState<string>();
	const work = (what: () => Promise<void>) => {
		setShowing(true);
		setFailed(undefined);
		void what()
			.catch((error: Error) => setFailed(error.message.replace(/^gneiss: /, "")))
			.finally(() => setShowing(false));
	};
	const lines = useMemo(() => {
		const real = files.filter((f) => !f.noise);
		const sum = (list: typeof files) => list.reduce((n, f) => n + f.add + f.del, 0);
		return { all: sum(real), read: sum(real.filter((f) => read.has(f.path))), quiet: files.length - real.length };
	}, [files, read]);
	const changed = files.filter((f) => states.get(f.path) === "changed").length;
	// First what changed since it was read; then the parts the tour goes through, as it does; then those with a question;
	// and among equals where there is most code left to read.
	const next = useMemo(() => {
		const toured = tour
			? partsOf(
					tour.chapters.flatMap((c) => c.code),
					index,
				).map((p) => p.id)
			: [];
		const news = (p: (typeof atlas.parts)[number]) => p.files.some((f) => states.get(f) === "changed");
		const rank = (p: (typeof atlas.parts)[number]) =>
			news(p) ? -1 : toured.includes(p.id) ? toured.indexOf(p.id) : p.watch ? 1e3 : 1e4;
		const left = new Map(
			atlas.parts.map((p) => [p.id, toRead(p.files.filter((f) => !read.has(f)).map((f) => index.file.get(f)!))]),
		);
		return [...atlas.parts]
			.sort((a, b) => rank(a) - rank(b) || left.get(b.id)! - left.get(a.id)!)
			.find(
				(p) =>
					(p.id !== view.part || view.round === true) &&
					p.files.some((f) => !read.has(f) && (!index.file.get(f)!.noise || states.get(f) === "changed")),
			);
	}, [atlas, tour, read, states, index, view.part, view.round]);
	const ready = loop?.ready && !loop.ready.seen && loop.round > 0 && loop.state === "reading" ? loop.ready : undefined;
	const count = (did: string) =>
		ready?.claims.filter((c) => (c.did === "fixed" && c.seen === "none" ? "check" : c.did) === did).length ?? 0;
	const says = (
		[
			[count("fixed"), "fixed"],
			[count("answered"), "answered"],
			[count("not_done"), "not done"],
			[count("check"), "to check"],
			[ready?.missing.length ?? 0, "without an answer"],
		] as const
	)
		.filter(([n]) => n)
		.map(([n, word]) => `${n} ${word}`)
		.join(", ");
	const away = loop?.state === "away";
	// At rest a while after it was sent, and no word: a moment more, as one that was just sent has not begun.
	const late = useLater(away && to.ours && !working, 8_000, `${loop?.last?.key} ${loop?.nudged ?? 0}`);
	const lost = loop?.last && !loop.last.arrived ? loop.last : undefined;
	const on = `${review.source.base} ${review.source.tree}`;
	const gone = loop?.state === "approved" && loop.last !== undefined && loop.last.code !== on;
	const since = loop?.state === "approved" ? "Code changed since you approved" : "Code changed since you opened this";
	// One thing at a time, the one that asks for something first.
	const news: { says: string; does: string; work(): Promise<void>; other?: string } | undefined = trouble
		? {
				says: trouble.says,
				does: trouble.note ? "Show" : "Good",
				work: async () => {
					forget();
					const { note } = trouble;
					if (note?.messages.length) setOpenNote(note.id);
					else if (note) annotate(note.anchor);
				},
			}
		: lost
			? {
					says: "Not sure your review arrived.",
					does: "Send it again",
					work: () => again(false),
					other: "Keep writing",
				}
			: ready
				? { says: `Ready again${says ? `: ${says}` : ""}`, does: "Show", work: showRound }
				: newer !== undefined
					? { says: `${since}: ${num(newer)} ${newer === 1 ? "file" : "files"}`, does: "Show", work: show }
					: late
						? { says: "The agent stopped without saying it is ready", does: "Ask it to go on", work: nudge }
						: undefined;
	const waiting = notes.filter((n) => stateOf(n) === "back").length;
	const open = notes.filter((n) => stateOf(n) !== "settled" && n.messages.length).length;
	const calls = drafts.length > 0 || (!next && waiting === 0 && !away && loop?.state !== "approved");
	const told = news && (
		<output className="news">
			<span>{failed ? `Not done: ${failed}` : news.says}</span>
			{news.other && (
				<button type="button" disabled={showing} onClick={() => work(() => again(true))}>
					{news.other}
				</button>
			)}
			<button type="button" disabled={showing} onClick={() => work(news.work)}>
				{showing ? "One moment" : news.does}
			</button>
		</output>
	);
	if (only) return told ? <div className="news-at">{told}</div> : null;
	return (
		<footer className="along" data-told={away || loop?.state === "approved" || undefined}>
			{told}
			<div className="bar">
				<i style={{ width: `${(lines.read / Math.max(1, lines.all)) * 100}%` }} />
			</div>
			<p>
				{loop?.state === "approved" ? (
					gone ? (
						<b>Changed since you approved</b>
					) : (
						"Approved as it is"
					)
				) : away ? (
					`With ${to.name || "the agent"}`
				) : changed > 0 ? (
					<>
						<b>
							{num(changed)} {changed === 1 ? "file" : "files"} changed
						</b>{" "}
						<span className="quieter">since you read {changed === 1 ? "it" : "them"}</span>
					</>
				) : (
					<>
						{num(lines.read)} of {num(lines.all)} lines read
						{lines.quiet > 0 && (
							<span className="quieter">{`, ${lines.quiet} generated ${lines.quiet === 1 ? "file" : "files"} left out`}</span>
						)}
					</>
				)}
			</p>
			{view.from !== undefined && (
				<button type="button" className="redraw" onClick={() => go({ finds: view.from })}>
					{view.from.startsWith("uses ")
						? "Back to the uses"
						: view.from.includes(".reach-")
							? "Back to the effect"
							: "Back to the finding"}
				</button>
			)}
			{next && view.from === undefined && (
				<button
					type="button"
					className={calls || tour ? "redraw" : "main"}
					onClick={() =>
						go({
							part: next.id,
							path: undefined,
							symbol: undefined,
							tab: "contracts",
							flow: undefined,
							layer: undefined,
						})
					}
				>
					Next<span>: {next.name}</span>
				</button>
			)}
			<button type="button" className="quiet" data-look={waiting > 0 || undefined} onClick={tray}>
				Notes{open > 0 ? ` ${open}` : ""}
			</button>
			<button type="button" className={calls ? "main" : "line"} disabled={lost !== undefined} onClick={finish}>
				Finish{drafts.length > 0 ? ` · ${drafts.length}` : ""}
			</button>
		</footer>
	);
}

/** Whether something has held for `ms`, counted anew with `name`. */
function useLater(holds: boolean, ms: number, name: string): boolean {
	const [since, setSince] = useState<string>();
	useEffect(() => {
		if (!holds) return setSince(undefined);
		const timer = setTimeout(() => setSince(name), ms);
		return () => clearTimeout(timer);
	}, [holds, ms, name]);
	return holds && since === name;
}
