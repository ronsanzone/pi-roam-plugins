import { useMemo, useState } from "react";
import { toRead } from "../model/order.ts";
import { num } from "./bits.tsx";
import { useDesk } from "./state.tsx";
import { partsOf } from "./tour/Tour.tsx";

/** Along the bottom: how far one is, what changed since, and what to read next. */
export function Foot() {
	const { review, atlas, index, view, go, read, states, tour, newer, show } = useDesk();
	const { files } = review.facts;
	// A large change takes seconds to read again.
	const [showing, setShowing] = useState(false);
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
					p.id !== view.part &&
					p.files.some((f) => !read.has(f) && (!index.file.get(f)!.noise || states.get(f) === "changed")),
			);
	}, [atlas, tour, read, states, index, view.part]);
	return (
		<footer className="along">
			{newer !== undefined && (
				<output className="news">
					<span>
						Code changed since you opened this: {num(newer)} {newer === 1 ? "file" : "files"}
					</span>
					<button
						type="button"
						disabled={showing}
						onClick={() => {
							setShowing(true);
							void show().finally(() => setShowing(false));
						}}
					>
						{showing ? "Reading it" : "Show"}
					</button>
				</output>
			)}
			<div className="bar">
				<i style={{ width: `${(lines.read / Math.max(1, lines.all)) * 100}%` }} />
			</div>
			<p>
				{changed > 0 ? (
					<>
						<b>
							{num(changed)} {changed === 1 ? "file" : "files"} changed
						</b>{" "}
						since you read {changed === 1 ? "it" : "them"}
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
			{next && (
				<button
					type="button"
					className={tour && !changed ? "redraw" : "main"}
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
					Next: {next.name}
				</button>
			)}
		</footer>
	);
}
