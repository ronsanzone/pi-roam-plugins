import { useMemo, useState } from "react";
import { type Note, stateOf } from "../model/marks.ts";
import { FindsButton } from "./Findings.tsx";
import { about, standing } from "./notes/Thread.tsx";
import { ReachButton } from "./Reach.tsx";
import { Code } from "./reader/Code.tsx";
import { useDesk } from "./state.tsx";

/** A new round: what the agent says became of each note, and only the code that is new, what nobody asked for apart. */
export function Round() {
	const { loop, finds, notes, atlas, index, states, read, markRead, go, open, setOpenNote } = useDesk();
	// What was said for a round that has gone back since is over.
	const ready = loop?.state === "away" ? undefined : loop?.ready;
	const claims = ready?.claims ?? [];
	// What is new as it opened: read by now, it stays in sight.
	const [fresh] = useState(() => [...index.file.keys()].filter((p) => states.get(p) === "changed"));
	const { asked, unasked } = useMemo(() => {
		const alone = new Map<string, { line: number; endLine: number }[]>();
		for (const { path, ...at } of ready?.unasked ?? [])
			if (index.file.has(path)) alone.set(path, [...(alone.get(path) ?? []), at]);
		const claimed = new Set(claims.flatMap((c) => c.at.map((s) => s.path)));
		for (const c of claims) {
			const anchor = notes.find((n) => n.id === c.note)?.anchor;
			if (c.did === "fixed" && c.seen !== "none" && anchor?.kind === "lines") claimed.add(anchor.path);
		}
		const edited = [...new Set([...fresh, ...alone.keys(), ...claimed])].filter((p) => index.file.has(p));
		return {
			asked: edited.filter((p) => claimed.has(p) || !alone.has(p)),
			unasked: edited.filter((p) => !claimed.has(p) && alone.has(p)),
		};
	}, [ready, claims, notes, fresh, index]);
	const list = [...asked, ...unasked].join("\n");
	// The same files are the same list, or the code would be laid out anew each time.
	const files = useMemo(() => list.split("\n").filter(Boolean), [list]);
	const all = files.every((f) => read.has(f));
	const mixed = (ready?.unasked ?? []).filter((e) => asked.includes(e.path));
	// What to doubt first, then what was left out.
	const weight = (n: Note) => (standing(n, loop).warn ? 0 : stateOf(n) === "sent" ? 1 : 2);
	const rows = notes
		.filter((n) => stateOf(n) !== "settled" && (claims.some((c) => c.note === n.id) || ready?.missing.includes(n.id)))
		.sort((a, b) => weight(a) - weight(b));
	const told = (ready || rows.length > 0 || files.length === 0) && (
		<div className="told-of">
			{ready && <p>{ready.summary}</p>}
			{rows.map((n) => {
				const { says, warn } = standing(n, loop);
				return (
					<button type="button" key={n.id} title={about(n.anchor, atlas, index)} onClick={() => setOpenNote(n.id)}>
						<b data-warn={warn}>{warn ? "Says fixed, nothing changed there" : says}</b>
						<span>{n.messages.find((m) => m.by === "me")?.text}</span>
					</button>
				);
			})}
			{mixed.length > 0 && (
				<p>
					No note asked for{" "}
					{mixed.slice(0, 6).map((e) => (
						<button
							type="button"
							className="redraw"
							key={`${e.path}:${e.line}`}
							onClick={() => open(e.path)}
						>{`${e.path.split("/").at(-1)}:${e.line}`}</button>
					))}
					{mixed.length > 6 && ` and ${mixed.length - 6} more edits`}
				</p>
			)}
			{files.length === 0 && <p>No code changed since you read it.</p>}
			{finds.passes.length > 0 && (
				<p>
					<FindsButton main={false} /> <ReachButton />
				</p>
			)}
		</div>
	);
	return (
		<section className="reader round">
			<header>
				<div className="title">
					<h2>{ready ? `Round ${ready.round}` : "New edits"}</h2>
					{files.length > 0 && (
						<button type="button" className="quiet" onClick={() => markRead(files, !all)}>
							{all ? "Not read" : "All read"}
						</button>
					)}
					<button type="button" className="quiet" onClick={() => go({ round: false })}>
						Close
					</button>
				</div>
			</header>
			<div className="rounds">
				{files.length ? (
					<Code
						paths={files}
						split={false}
						since
						head={told || undefined}
						apart={{ paths: unasked, says: "No note asked for this" }}
					/>
				) : (
					told
				)}
			</div>
		</section>
	);
}
