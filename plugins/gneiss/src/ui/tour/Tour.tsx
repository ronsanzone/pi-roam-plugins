import { type FileDiffMetadata, parsePatchFiles, type SelectedLineRange } from "@pierre/diffs";
import { CodeView } from "@pierre/diffs/react";
import { useEffect, useMemo, useState } from "react";
import { sight } from "../../model/slice.ts";
import { bare, type Place, type StandingTour } from "../../model/tour.ts";
import type { Part } from "../../model/types.ts";
import { Count } from "../bits.tsx";
import { useHost } from "../host.ts";
import { floats } from "../notes/Panel.tsx";
import { Thread } from "../notes/Thread.tsx";
import { OPTIONS, quote, useColors, usePoolReady } from "../reader/Code.tsx";
import { type Index, useDesk } from "../state.tsx";
import { Telling } from "./Telling.tsx";

const symbolOf = ({ file, symbol }: Place, index: Index) =>
	symbol ? index.symbolsOf.get(file)?.find((s) => s.name === bare(symbol)) : undefined;
/** The parts of the map a chapter's code is in; a map being drawn does not have all of them yet. */
export const partsOf = (code: Place[], index: Index): Part[] =>
	[...new Set(code.map((c) => index.partOf.get(c.file)))].flatMap((id) => index.part.get(id ?? "") ?? []);

/** The words of the page that is open. */
export function Words() {
	const { tour, index, view, go, annotate, review } = useDesk();
	const whole = review.source.kind === "whole";
	const page = view.tour!;
	const { background, change, chapters, terms, title } = tour!;
	if (page === 0)
		return (
			<div className="words-of">
				<h2>{title}</h2>
				<h3>{whole ? "What it is" : "Before"}</h3>
				<Telling text={background} />
				<h3>{whole ? "In use" : "What changes"}</h3>
				<Telling text={change} />
				{terms.length > 0 && (
					<details>
						<summary>Words used here</summary>
						<dl>
							{terms.map((t) => (
								<div key={t.term}>
									<dt>{t.term}</dt>
									<dd>{t.means}</dd>
								</div>
							))}
						</dl>
					</details>
				)}
			</div>
		);
	const chapter = chapters[page - 1];
	if (!chapter)
		return (
			<div className="words-of">
				<h2>What is left to read</h2>
				<p>
					The tour stops at the code that decides things. On this page is the rest{whole ? "" : " of the change"},
					and what of it you can skim.
				</p>
				{tour!.skim.map((s) => (
					<div className="skim" key={s.what}>
						<Telling text={`**${s.what.replace(/\.$/, "")}.** ${s.why}`} />
					</div>
				))}
			</div>
		);
	const [first] = chapter.code;
	const parts = partsOf(chapter.code, index);
	const sym = first && symbolOf(first, index);
	const { concern } = chapter;
	const moved = tour!.moved.includes(page - 1);
	return (
		<div className="words-of">
			<small>
				{page} of {chapters.length}
			</small>
			<h2>{chapter.title}</h2>
			{tour!.moved.includes(page - 1) && (
				<p className="movedon">The code moved on after this was written{missed(tour!, page - 1)}</p>
			)}
			<Telling text={chapter.text} terms={terms} />
			{concern && (
				<div className="concern">
					<small>For you to judge</small>
					{moved && <p className="movedon">The code here changed since. This may be settled already.</p>}
					<h3>
						{concern.ask.split("`").map((piece, i) =>
							// biome-ignore lint: pieces of one sentence
							i % 2 ? <code key={i}>{piece}</code> : piece,
						)}
					</h3>
					<Telling text={concern.why} />
					<button
						type="button"
						className="redraw"
						hidden={!parts.length}
						onClick={() =>
							annotate(
								sym
									? { kind: "symbol", part: parts[0]!.id, symbol: sym.id }
									: { kind: "part", part: parts[0]!.id },
								`${concern.ask}\n\n${concern.why}\n\n${moved ? "The code changed after this was written. Is it still so, or settled by now? If it is, say by which commit." : "Is this right? Check it against the code."}`,
							)
						}
					>
						Have it checked
					</button>
				</div>
			)}
			<div className="ways">
				<span>On the map</span>
				{parts.map((p) => (
					<button
						type="button"
						key={p.id}
						data-change={p.change}
						onClick={() => go({ part: p.id, path: undefined, symbol: undefined, tab: "contracts" })}
					>
						{p.name}
					</button>
				))}
			</div>
		</div>
	);
}

/** The places of a chapter whose code is gone, by the names it gave them. */
const missed = (tour: StandingTour, chapter: number) => {
	const names = tour.chapters[chapter]!.code.flatMap((c, i) =>
		tour.gone.includes(`${chapter} ${i}`) ? [c.symbol ? bare(c.symbol) : c.file.split("/").at(-1)!] : [],
	);
	return names.length ? `. Not there any more: ${names.join(", ")}.` : ".";
};

type Meta = { note: string };
const texts = new Map<string, string>();

/** The same one each time: a new list asks for its code again, and asking draws the page again. */
const NONE: Place[] = [];

/** What is beside the words: a chapter's code, or at the end the parts not shown. On the opening page the map is. */
export function Beside() {
	const { tour, view, index } = useDesk();
	const page = view.tour!;
	const there = useMemo(
		() =>
			tour!.chapters.map((c, i) =>
				c.code.filter((p, n) => index.file.has(p.file) && !tour!.gone.includes(`${i} ${n}`)),
			),
		[tour, index],
	);
	if (page === 0) return null;
	return tour!.chapters[page - 1] ? (
		<Sights key={page} code={there[page - 1]!} next={there[page] ?? NONE} />
	) : (
		<LeftOut />
	);
}

/** Only the code a chapter speaks of, each piece under what it is and what to look for. */
function Sights({ code, next }: { code: Place[]; next: Place[] }) {
	const { review, index, open, notes, openNote, annotate } = useDesk();
	const shown = notes.find((n) => n.id === openNote);
	const floating = shown !== undefined && floats(shown, index.file, false);
	const host = useHost();
	const colors = useColors();
	const ready = usePoolReady();
	const [, loaded] = useState(0);
	const key = (path: string) => `${path}@${index.file.get(path)!.hash}`;

	// The next chapter's too, so that going on does not wait.
	// biome-ignore lint: `key` follows from index
	useEffect(() => {
		const missing = [...new Set([...code, ...next].map((c) => c.file))].filter((p) => !texts.has(key(p)));
		if (!missing.length) return;
		let stale = false;
		host.patches(review.id, missing).then((all) => {
			all.forEach((t, i) => texts.set(key(missing[i]!), t));
			if (!stale) loaded((n) => n + 1);
		});
		return () => void (stale = true);
	}, [code, next, review.id, index, host.patches]);

	const there = code.every((c) => texts.has(key(c.file)));
	// biome-ignore lint: `key` follows from index
	const seen = useMemo(() => {
		if (!there) return [];
		return code.flatMap(
			(place, i): { id: string; place: Place; diff: FileDiffMetadata; line?: number; old: boolean }[] => {
				const { patch, line, old } = sight(texts.get(key(place.file))!, place, symbolOf(place, index));
				const id = `${i}:${place.file}`;
				const diff = parsePatchFiles(patch, { cacheKeyPrefix: `${key(place.file)}${place.symbol}${place.line}` })[0]
					?.files[0];
				return diff ? [{ id, place, diff, old, ...(line === undefined ? {} : { line }) }] : [];
			},
		);
	}, [code, there, index]);
	const items = useMemo(
		() =>
			seen.map(({ id, place, diff }) => {
				const mine = notes.filter((n) => n.anchor.kind === "lines" && n.anchor.path === place.file);
				return {
					id,
					type: "diff" as const,
					fileDiff: diff,
					version: mine.length + 1,
					annotations: mine.map((n) => {
						const a = n.anchor as { side: string; endLine: number };
						return {
							side: a.side === "old" ? ("deletions" as const) : ("additions" as const),
							lineNumber: a.endLine,
							metadata: { note: n.id },
						};
					}),
				};
			}),
		[seen, notes],
	);
	const words = (
		<div className="inwords">
			<Words />
		</div>
	);
	if (!ready || !there) return <div className="code">{words}</div>;
	return (
		<CodeView<Meta>
			className="code"
			items={items}
			options={{
				...OPTIONS,
				...colors,
				hunkSeparators: "simple",
				unsafeCSS: `${OPTIONS.unsafeCSS} [data-look]{box-shadow:inset 3px 0 var(--way);background:color-mix(in oklab,var(--way) 15%,transparent)!important}`,
				// The line to find, marked in the code itself.
				onPostRender: (node: HTMLElement, _: unknown, __: unknown, context?: { item: { id: string } }) => {
					const at = seen.find((s) => s.id === context?.item.id);
					const side = at?.old ? "change-deletion" : ":not([data-line-type=change-deletion])";
					if (at?.line === undefined) return;
					const line = node.shadowRoot?.querySelector(
						at.old ? `[data-line="${at.line}"][data-line-type="${side}"]` : `[data-line="${at.line}"]${side}`,
					);
					line?.setAttribute("data-look", "");
				},
				enableGutterUtility: true,
				enableLineSelection: true,
				onGutterUtilityClick: (range: SelectedLineRange, context: { item: { id: string } }) => {
					const { diff, place } = seen.find((s) => s.id === context.item.id)!;
					const old = (range.endSide ?? range.side) === "deletions";
					const [line, endLine] = [Math.min(range.start, range.end), Math.max(range.start, range.end)];
					annotate({
						kind: "lines",
						part: index.partOf.get(place.file)!,
						path: place.file,
						side: old ? "old" : "new",
						line,
						endLine,
						quote: quote(diff, old, line, endLine),
					});
				},
			}}
			renderCodeViewHeader={() => words}
			renderCustomHeader={(item) => {
				const { place } = seen.find((s) => s.id === item.id)!;
				const sym = symbolOf(place, index);
				const to = () => open(sym?.id ?? place.file);
				return (
					<div className="sight">
						<div>
							<button type="button" className="to" data-change={sym?.change} onClick={to}>
								{place.symbol ? bare(place.symbol) : place.file.split("/").at(-1)}
							</button>
							<span title={place.file}>
								{place.symbol ? place.file.split("/").at(-1) : place.file.split("/").slice(0, -1).join("/")}
							</span>
							<button type="button" className="quiet" onClick={to}>
								Whole file
							</button>
						</div>
						<Telling text={place.lead} />
					</div>
				);
			}}
			renderAnnotation={(...args) => (
				<Thread id={args[0].metadata.note} open={openNote === args[0].metadata.note && !floating} inline />
			)}
		/>
	);
}

/** The parts the tour did not open, or only touched: first those with a question of their own. */
function LeftOut() {
	const { atlas, tour, index, go, read } = useDesk();
	const shown = new Set(tour!.chapters.flatMap((c) => c.code.map((p) => p.file)));
	const rows = atlas.parts
		.map((part) => {
			const files = part.files.map((f) => index.file.get(f)!).filter((f) => !f.noise);
			const rest = files.filter((f) => !shown.has(f.path));
			const code = rest.reduce((n, f) => n + (f.test ? 0 : f.add + f.del), 0);
			return {
				part,
				rest: rest.length,
				files: files.length,
				code,
				visited: rest.length < files.length,
				done: part.files.every((f) => read.has(f)),
			};
		})
		.filter((r) => r.rest > 0 && !r.done)
		.sort((a, b) => b.code - a.code);
	return (
		<div className="leftout">
			<div className="inwords">
				<Words />
			</div>
			<h3>Not shown, by part of the map</h3>
			{rows.map((r) => (
				<button
					type="button"
					key={r.part.id}
					onClick={() => go({ part: r.part.id, path: undefined, symbol: undefined, tab: "contracts" })}
				>
					<b>{r.part.name}</b>
					<Count add={index.weight.get(r.part.id)!.add} del={index.weight.get(r.part.id)!.del} />
					<span>{r.part.summary}</span>
					<small>
						{r.visited ? `${r.rest} of ${r.files} files` : `${r.files} ${r.files === 1 ? "file" : "files"}`}
					</small>
				</button>
			))}
		</div>
	);
}

/** Along the bottom, where it stays: the way on. */
export function Onward() {
	const { tour, view, go } = useDesk();
	const page = view.tour!;
	const names = ["What this is about", ...tour!.chapters.map((c) => c.title), "What is left to read"];
	return (
		<footer className="onward">
			<button type="button" className="back" disabled={page === 0} onClick={() => go({ tour: page - 1 })}>
				Back
			</button>
			<div className="dots">
				{names.map((name, i) => (
					<button
						type="button"
						key={name}
						aria-label={name}
						title={name}
						data-on={i === page || undefined}
						data-past={i < page || undefined}
						onClick={() => go({ tour: i })}
					/>
				))}
			</div>
			<button type="button" className="quiet" onClick={() => go({ tour: undefined })}>
				To the map
			</button>
			<button
				type="button"
				className="main"
				onClick={() => go({ tour: page === names.length - 1 ? undefined : page + 1 })}
			>
				{page === names.length - 1 ? "Done" : "Next"}
			</button>
		</footer>
	);
}
