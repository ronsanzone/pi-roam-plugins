import { useState } from "react";
import { num } from "./bits.tsx";
import { FindsButton } from "./Findings.tsx";
import { useHost } from "./host.ts";
import { ReachButton } from "./Reach.tsx";
import { ScopeButton } from "./Scope.tsx";
import { Missing, useDesk } from "./state.tsx";
import { partsOf } from "./tour/Tour.tsx";

/** What the change is, and the ways through it. */
export function Story({ watch, point }: { watch(): void; point(parts: string[] | undefined): void }) {
	const { review, atlas, index, drawing, older, draw, view, go, film, filmState, askFilm, tour, tourState, askTour } =
		useDesk();
	const { who } = useHost();
	const [whole, setWhole] = useState(false);
	const { files } = review.facts;
	const { scope } = review.source;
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
					)}{" "}
					<ScopeButton />
				</small>
				<h1>{scope.kind === "commit" ? scope.title : (tour?.title ?? atlas.title)}</h1>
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
						{tour.moved.length > 0 &&
							(tourState === "writing" ? (
								<span className="reading"> {who} is writing it again</span>
							) : (
								<button type="button" className="redraw again" onClick={askTour}>
									Write it again
								</button>
							))}
						{typeof tourState === "object" && (
							<span className="failed"> It did not work: {tourState.failed}</span>
						)}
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
				<p>
					<FindsButton main={!tour} /> <ReachButton />
				</p>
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
						{film?.older && filmState !== "writing" && (
							<span>
								{" "}
								It is of earlier code.{" "}
								<button type="button" className="redraw" onClick={askFilm}>
									Make it again
								</button>
							</span>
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
				<Missing of={review.source.missing} />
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
											{tour.moved.includes(i - 1) && <small>code moved on</small>}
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
		</aside>
	);
}
