import { useState } from "react";
import { num } from "./bits.tsx";
import { FindsButton, useFinds } from "./Findings.tsx";
import { useHost } from "./host.ts";
import { type Choice, Menu, ScopeButton } from "./Scope.tsx";
import { Missing, useDesk } from "./state.tsx";
import { partsOf } from "./tour/Tour.tsx";

/** What the change is, and the ways through it. */
export function Story({
	watch,
	find,
	point,
}: {
	watch(): void;
	find(): void;
	point(parts: string[] | undefined): void;
}) {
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
	const takeTour = () => start(Math.min(view.reached ?? 0, tour!.chapters.length + 1));
	const finds = useFinds();
	const walk = (id: string) =>
		go({
			...{ flow: view.flow === id ? undefined : id, step: 0, sequence: false },
			...{ part: undefined, layer: undefined },
		});
	const drawn = atlas.by === "model" && drawing.state !== "drawing";
	// Once in a while, so not in sight: each is one tap further.
	const more: Choice[] = [
		...(tour
			? [{ key: "tour", name: view.reached ? "Go on with the tour" : "Take the tour", does: takeTour }]
			: tourState === "writing"
				? []
				: [{ key: "tour", name: "Write a tour", does: askTour }]
		).map((c) => ({ ...c, only: "low" as const })),
		...(review.source.kind === "whole"
			? []
			: [{ key: "eyes", name: finds.says, only: "low" as const, does: () => go({ finds: finds.to }) }]),
		{ key: "find", name: "Find a name", about: "A part, a file or a function", only: "narrow", does: find },
		...(film ? [{ key: "film", name: "Watch the explainer", only: "low" as const, does: watch }] : []),
		...(drawn && filmState !== "writing" && (!film || film.older)
			? [
					film
						? { key: "make", name: "Make the explainer again", about: "It is of earlier code", does: askFilm }
						: { key: "make", name: "Make an explainer", about: "A short film of the change", does: askFilm },
				]
			: []),
		...(tour?.moved.length && tourState !== "writing"
			? [
					{
						key: "again",
						name: "Write the tour again",
						about: "The code moved on after it was written",
						does: askTour,
					},
				]
			: []),
		...(older && drawing.state !== "drawing"
			? [{ key: "draw", name: "Draw the map again", about: "The change moved on after it was drawn", does: draw }]
			: []),
		...(drawing.state === "failed" ? [{ key: "retry", name: "Have the map drawn again", does: draw }] : []),
		...atlas.flows.map((f) => ({
			...{ key: f.id, name: `Walk: ${f.name}`, only: "narrow" as const },
			does: () => walk(f.id),
		})),
	];
	const said = [
		tourState === "writing" && {
			text: `${who} is ${tour ? "writing the tour again" : "reading the code to write the tour"}. That takes a few minutes`,
		},
		typeof tourState === "object" && { text: `The tour could not be written: ${tourState.failed}`, failed: true },
		drawing.state === "drawing" && {
			text:
				atlas.by === "code"
					? "The model is reading the change. Until then, this map shows its folders."
					: "Drawing the map",
		},
		drawing.state === "failed" && { text: `The model could not draw the map: ${drawing.why}`, failed: true },
		filmState === "writing" && { text: `${who} is writing the explainer. That takes a minute or more` },
		typeof filmState === "object" && { text: `The explainer could not be made: ${filmState.failed}`, failed: true },
	]
		.filter((s) => s !== false)
		.map((s) => ({ failed: false, ...s, key: s.text }));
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
				<div className="calls">
					{tour ? (
						<button type="button" className="redraw" onClick={takeTour}>
							{view.reached ? "Go on with the tour" : "Take the tour"}
						</button>
					) : (
						tourState !== "writing" && (
							<button type="button" className="redraw" onClick={askTour}>
								Write a tour
							</button>
						)
					)}
					{film && (
						<button type="button" className="redraw" onClick={watch}>
							Watch the explainer
						</button>
					)}
					<FindsButton />
					<Menu label="More" look="redraw" rows={more} />
				</div>
				{said.map(({ key, text, failed }) => (
					<p key={key} className={failed ? "failed" : "reading"}>
						{text}
					</p>
				))}
				{drawing.state === "none" && (
					<p>
						This map shows folders and the calls between them.{" "}
						<button type="button" className="redraw" onClick={draw}>
							Have a model draw the real one
						</button>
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
						<button type="button" key={f.id} data-on={view.flow === f.id || undefined} onClick={() => walk(f.id)}>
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
