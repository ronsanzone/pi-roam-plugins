import { useMemo, useState } from "react";
import { num } from "./bits.tsx";
import { useHost } from "./host.ts";
import { useDesk } from "./state.tsx";
import { partsOf } from "./tour/Tour.tsx";

/** What the change is, the ways through it, and what is left to read. */
export function Story({ watch, point }: { watch(): void; point(parts: string[] | undefined): void }) {
	const {
		review,
		atlas,
		index,
		drawing,
		older,
		draw,
		view,
		go,
		read,
		film,
		filmState,
		askFilm,
		tour,
		tourState,
		askTour,
	} = useDesk();
	const { who } = useHost();
	const [whole, setWhole] = useState(false);
	const { files } = review.facts;
	const lines = useMemo(() => {
		const real = files.filter((f) => !f.noise);
		const sum = (list: typeof files) => list.reduce((n, f) => n + f.add + f.del, 0);
		return { all: sum(real), read: sum(real.filter((f) => read.has(f.path))), quiet: files.length - real.length };
	}, [files, read]);
	// The parts the tour goes through, as it does; then those with a question; then the rest from the top.
	const next = useMemo(() => {
		const toured = tour
			? partsOf(
					tour.chapters.flatMap((c) => c.code),
					index,
				).map((p) => p.id)
			: [];
		const rank = (id: string, watch?: string) => (toured.includes(id) ? toured.indexOf(id) : watch ? 1e3 : 1e4);
		return [...atlas.parts]
			.sort((a, b) => rank(a.id, a.watch) - rank(b.id, b.watch))
			.find((p) => p.id !== view.part && p.files.some((f) => !read.has(f) && !index.file.get(f)!.noise));
	}, [atlas, tour, read, index, view.part]);
	const start = (page: number) => {
		point(undefined);
		go({ tour: page, part: undefined, flow: undefined, sequence: false, layer: undefined });
	};
	const add = files.reduce((n, f) => n + f.add, 0);
	const del = files.reduce((n, f) => n + f.del, 0);
	return (
		<aside className="story">
			<div className="top">
				<small>
					{review.source.url ? (
						<a href={review.source.url} target="_blank" rel="noreferrer">
							{review.source.label}
						</a>
					) : (
						review.source.label
					)}
				</small>
				<h1>{tour?.title ?? atlas.title}</h1>
				{atlas.thesis && !tour ? (
					<p className="thesis" data-whole={whole || undefined} onClick={() => setWhole(!whole)}>
						{atlas.thesis}
					</p>
				) : null}
				{tour ? (
					<p className="explain">
						<button
							type="button"
							className="main"
							onClick={() => start(Math.min(view.reached ?? 0, tour.chapters.length + 1))}
						>
							{view.reached ? "Go on with the tour" : "Take the tour"}
						</button>
					</p>
				) : tourState === "writing" ? (
					<p className="reading">{who} is reading the code to write the tour. That takes a few minutes</p>
				) : (
					<p>
						{typeof tourState === "object" && (
							<span className="failed">The tour could not be written: {tourState.failed} </span>
						)}
						<button type="button" className="redraw" onClick={askTour}>
							Write a tour
						</button>
					</p>
				)}
				{drawing.state === "none" && (
					<p>
						This map shows folders and the calls between them.{" "}
						<button type="button" className="redraw" onClick={draw}>
							Have a model draw the real one
						</button>
					</p>
				)}
				{drawing.state === "drawing" && (
					<p className="reading">
						{atlas.by === "code"
							? "The model is reading the change. Until then, this map shows its folders."
							: "Drawing the map"}
					</p>
				)}
				{older && drawing.state !== "drawing" && (
					<p>
						The change moved on after this map was drawn.{" "}
						<button type="button" className="redraw" onClick={draw}>
							Draw it again
						</button>
					</p>
				)}
				{drawing.state === "failed" && (
					<p className="failed">
						The model could not draw the map: {drawing.why}{" "}
						<button type="button" className="redraw" onClick={draw}>
							Try again
						</button>
					</p>
				)}
				{atlas.by === "model" && drawing.state !== "drawing" && (
					<p className="explain">
						{film ? (
							<button type="button" className={tour ? "redraw" : "main"} onClick={watch}>
								Watch the explainer
							</button>
						) : filmState === "writing" ? (
							<span className="reading">
								{who} is writing the explainer, and reads the code first. That takes a minute or more
							</span>
						) : (
							<button type="button" className="redraw" onClick={askFilm}>
								Make an explainer
							</button>
						)}
						{typeof filmState === "object" && (
							<span className="failed"> It did not work: {filmState.failed}</span>
						)}
					</p>
				)}
				<p className="size">
					<span className="add">+{num(add)}</span> <span className="del">−{num(del)}</span> in {num(files.length)}{" "}
					files
				</p>
			</div>
			{tour && (
				<div className="stops">
					<ol>
						{["What this is about", ...tour.chapters.map((c) => c.title), "What is left to read"].map(
							(name, i) => {
								const code = tour.chapters[i - 1]?.code;
								return (
									<li key={name}>
										<button
											type="button"
											data-past={i < (view.reached ?? 0) || undefined}
											onPointerEnter={() => code && point(partsOf(code, index).map((p) => p.id))}
											onPointerLeave={() => point(undefined)}
											onClick={() => start(i)}
										>
											{name}
										</button>
									</li>
								);
							},
						)}
					</ol>
				</div>
			)}
			{atlas.flows.length > 0 && (
				<div className="flows" data-brief={tour !== null || undefined}>
					<h3>Walk a flow</h3>
					{atlas.flows.map((f) => (
						<button
							type="button"
							key={f.id}
							data-on={view.flow === f.id || undefined}
							onClick={() =>
								go({
									flow: view.flow === f.id ? undefined : f.id,
									step: 0,
									part: undefined,
									layer: undefined,
									sequence: false,
								})
							}
						>
							<b>{f.name}</b>
							<span>{f.trigger}</span>
							<i>
								{f.steps.map((s, i) => (
									// biome-ignore lint: steps have no other name
									<u key={i} data-change={s.change} />
								))}
							</i>
						</button>
					))}
				</div>
			)}
			<div className="left">
				<div className="bar">
					<i style={{ width: `${(lines.read / Math.max(1, lines.all)) * 100}%` }} />
				</div>
				<p>
					{num(lines.read)} of {num(lines.all)} lines read
					{lines.quiet > 0 && (
						<span className="quieter">{`, ${lines.quiet} generated ${lines.quiet === 1 ? "file" : "files"} left out`}</span>
					)}
				</p>
				{next && (
					<div className="next">
						<button
							type="button"
							className={tour ? "redraw" : "main"}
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
							Read {next.name}
						</button>
					</div>
				)}
			</div>
		</aside>
	);
}
