import {
	type CodeViewItem,
	type FileDiffMetadata,
	parseDiffFromFile,
	parsePatchFiles,
	type SelectedLineRange,
} from "@pierre/diffs";
import { CodeView, type CodeViewHandle, useWorkerPool, WorkerPoolContextProvider } from "@pierre/diffs/react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Anchor } from "../../model/marks.ts";
import type { Since } from "../../model/seen.ts";
import type { Sym } from "../../model/types.ts";
import { useHost } from "../host.ts";
import { floats } from "../notes/Panel.tsx";
import { Thread } from "../notes/Thread.tsx";
import { useDesk } from "../state.tsx";

/** Colors are worked out in workers: on the page's own thread they would stall every scroll. */
export function CodeWorkers({ children }: { children: ReactNode }) {
	const { worker, colors } = useHost();
	return (
		<WorkerPoolContextProvider
			poolOptions={{ workerFactory: worker, poolSize: Math.min(3, navigator.hardwareConcurrency - 1) }}
			highlighterOptions={colors}
		>
			{children}
		</WorkerPoolContextProvider>
	);
}
export function usePoolReady(): boolean {
	const pool = useWorkerPool();
	const [ready, setReady] = useState(pool?.isInitialized() ?? true);
	useEffect(
		() => pool?.subscribeToStatChanges((stats) => stats.managerState === "initialized" && setReady(true)),
		[pool],
	);
	return ready;
}

export function useColors() {
	const { colors, dark } = useHost();
	return useMemo(
		() => ({
			theme: colors.theme,
			preferredHighlighter: colors.preferredHighlighter,
			themeType: dark ? ("dark" as const) : ("light" as const),
		}),
		[colors, dark],
	);
}

type Meta = { note: string };
export const OPTIONS = {
	diffStyle: "unified",
	diffIndicators: "bars",
	hunkSeparators: "line-info",
	lineDiffType: "word",
	maxLineDiffLength: 400,
	overflow: "scroll",
	stickyHeaders: true,
	unsafeCSS: "[data-diffs-header]{cursor:default}",
} as const;

/**
 * The diffs of `paths`, one long list. Patches come when a part is opened and stay. `since`: no more than what is new in
 * them since they were read.
 */
const patches = new Map<string, FileDiffMetadata>();
export function Code({ paths, split, since: only = false }: { paths: string[]; split: boolean; since?: boolean }) {
	const { review, index, view, go, read, since, markRead, notes, openNote, annotate } = useDesk();
	const shown = notes.find((n) => n.id === openNote);
	const floating = shown !== undefined && floats(shown, index.file);
	// Held once shown: read by now, a file's new edits stay what they were.
	const news = useRef(new Map<string, Since>());
	if (only) for (const path of paths) if (since.has(path)) news.current.set(path, since.get(path)!);
	const newIn = useCallback((path: string) => (only ? news.current.get(path) : undefined), [only]);
	const ready = usePoolReady();
	const host = useHost();
	const colors = useColors();
	const key = useCallback(
		(path: string) => {
			const { patch, from } = newIn(path) ?? {};
			const { hash, now } = index.file.get(path)!;
			return patch === undefined ? `${path}@${hash}` : `${path}@${from}..${now}`;
		},
		[index, newIn],
	);
	const [, loaded] = useState(0);
	const viewer = useRef<CodeViewHandle<Meta, undefined>>(null);
	const [opened, setOpened] = useState<Set<string>>(new Set());

	useEffect(() => {
		const keep = (path: string, text: string) => {
			const diff = parsePatchFiles(text, { cacheKeyPrefix: key(path) })[0]?.files[0];
			if (diff) patches.set(key(path), diff);
		};
		const here = paths.filter((p) => !patches.has(key(p)) && newIn(p)?.patch !== undefined);
		for (const path of here) keep(path, newIn(path)!.patch!);
		if (here.length) loaded((n) => n + 1);
		const missing = paths.filter((p) => !patches.has(key(p)) && !here.includes(p));
		if (!missing.length) return;
		let stale = false;
		host.patches(review.id, missing).then((texts) => {
			texts.forEach((text, i) => keep(missing[i]!, text));
			if (!stale) loaded((n) => n + 1);
		});
		return () => void (stale = true);
	}, [paths, review.id, key, newIn, host.patches]);

	const all = paths.every((p) => patches.has(key(p)));
	const versions = useRef(new Map<string, { key: string; version: number }>());
	const items = useMemo<CodeViewItem<Meta>[]>(() => {
		if (!all) return [];
		return paths.map((path) => {
			const file = index.file.get(path)!;
			const all = notes.filter((n) => n.anchor.kind === "lines" && n.anchor.path === path);
			// Among the new edits only the notes on them; the others are in the whole change.
			const mine = newIn(path) ? all.filter((n) => lineNow(patches.get(key(path))!, n.anchor as Lines) > 0) : all;
			const collapsed = opened.has(path)
				? false
				: read.has(path) || (!newIn(path) && (file.noise !== undefined || file.add + file.del > 4000));
			const state = `${collapsed} ${key(path)} ${mine.map((n) => n.id).join()}`;
			const last = versions.current.get(path);
			const version = last?.key === state ? last.version : (last?.version ?? 0) + 1;
			versions.current.set(path, { key: state, version });
			return {
				id: path,
				type: "diff",
				fileDiff: patches.get(key(path))!,
				collapsed,
				version,
				annotations: mine.map((n) => ({
					side: (n.anchor as Lines).side === "old" ? "deletions" : "additions",
					lineNumber: lineNow(patches.get(key(path))!, n.anchor as Lines),
					metadata: { note: n.id },
				})),
			};
		});
	}, [paths, all, notes, read, opened, index, key, newIn]);

	// biome-ignore lint: `jump` says when
	useEffect(() => {
		if (!all || !ready || !view.path || !paths.includes(view.path)) return;
		const symbol = view.symbol ? index.symbol.get(view.symbol) : undefined;
		if (items.find((i) => i.id === view.path)?.collapsed) setOpened((s) => new Set(s).add(view.path!));
		const note = symbol ? undefined : notes.find((n) => n.id === openNote)?.anchor;
		const lines = note?.kind === "lines" && note.path === view.path ? note : undefined;
		const line = symbol
			? firstLine(symbol, index.file.get(symbol.path)!.hunks)
			: lines && lineNow(patches.get(key(lines.path))!, lines);
		const timer = setTimeout(
			() =>
				viewer.current?.scrollTo(
					line
						? {
								type: "line",
								id: view.path!,
								lineNumber: line,
								side: symbol?.change === "removed" || lines?.side === "old" ? "deletions" : "additions",
								align: "start",
								// Above a note, the code it is about.
								offset: lines ? 150 : 64,
								behavior: "smooth-auto",
							}
						: { type: "item", id: view.path!, align: "start", behavior: "smooth-auto" },
				),
			30,
		);
		return () => clearTimeout(timer);
	}, [view.jump, all, ready, paths]);

	const note = (path: string, range: SelectedLineRange) => {
		const diff = patches.get(key(path))!;
		const old = (range.endSide ?? range.side) === "deletions";
		const [line, endLine] = [Math.min(range.start, range.end), Math.max(range.start, range.end)];
		annotate({
			kind: "lines",
			part: index.partOf.get(path)!,
			path,
			side: old ? "old" : "new",
			line,
			endLine,
			quote: quote(diff, old, line, endLine),
		});
	};

	if (!ready || !all) return <div className="code" />;
	return (
		<CodeView<Meta>
			ref={viewer}
			className="code"
			items={items}
			options={{
				...OPTIONS,
				...colors,
				diffStyle: split ? "split" : "unified",
				enableGutterUtility: true,
				enableLineSelection: true,
				onGutterUtilityClick: (range: SelectedLineRange, context: { item: { id: string } }) =>
					note(context.item.id, range),
				loadDiffFiles: async (diff) => {
					const both = await host.files(review.id, diff.name, newIn(diff.name)?.from);
					return {
						oldFile: { name: diff.prevName ?? diff.name, contents: both.old },
						newFile: { name: diff.name, contents: both.new },
					};
				},
			}}
			renderHeaderMetadata={(item) => (
				<>
					{newIn(item.id) && <New of={newIn(item.id)!} />}
					<label className="readbox">
						<input
							type="checkbox"
							checked={read.has(item.id)}
							onChange={(e) => {
								setOpened((s) => new Set([...s].filter((p) => p !== item.id)));
								markRead([item.id], e.target.checked);
							}}
						/>
						Read
					</label>
				</>
			)}
			renderHeaderPrefix={(item) => (
				<button
					type="button"
					className="fold"
					aria-label="Fold"
					data-shut={items.find((i) => i.id === item.id)?.collapsed || undefined}
					onClick={() =>
						setOpened((s) => toggled(s, item.id, items.find((i) => i.id === item.id)?.collapsed ?? false))
					}
				/>
			)}
			renderAnnotation={(...args) => (
				<Thread id={args[0].metadata.note} open={openNote === args[0].metadata.note && !floating} inline />
			)}
		/>
	);
	function toggled(s: Set<string>, id: string, shut: boolean): Set<string> {
		const next = new Set(s);
		if (shut) next.add(id);
		else next.delete(id);
		go({});
		return next;
	}
}

/** What there is to say of a file's new edits beside the edits. */
function New({ of: { why, moved, add, del, patch } }: { of: Since }) {
	const said =
		why === "lost"
			? "What you read is gone, so this is all of it"
			: why === "clash"
				? add + del === 0
					? "Main changed the same lines; yours were kept"
					: "Main changed the same lines"
				: patch !== undefined && add + del === 0
					? "No line changed, but the file did"
					: moved
						? "Main changed this file too"
						: undefined;
	return said ? <span className="newin">{said}</span> : null;
}

/** The first line of a symbol that the diff shows. */
function firstLine(
	symbol: Sym,
	hunks: { oldStart: number; oldLines: number; newStart: number; newLines: number }[],
): number {
	const old = symbol.change === "removed";
	const hunk = hunks.find((h) => (old ? h.oldStart + h.oldLines : h.newStart + h.newLines) > symbol.line);
	return Math.max(symbol.line, hunk ? (old ? hunk.oldStart : hunk.newStart) : symbol.line);
}

type Lines = Extract<Anchor, { kind: "lines" }>;

/** One side's lines as the diff has them, by number. */
function numbered(diff: FileDiffMetadata, old: boolean): Map<number, string> {
	const lines = old ? diff.deletionLines : diff.additionLines;
	const out = new Map<number, string>();
	if (!diff.isPartial) lines.forEach((text, i) => out.set(i + 1, text));
	else {
		for (const hunk of diff.hunks) {
			const [start, count, at] = old
				? [hunk.deletionStart, hunk.deletionCount, hunk.deletionLineIndex]
				: [hunk.additionStart, hunk.additionCount, hunk.additionLineIndex];
			for (let i = 0; i < count; i++) out.set(start + i, lines[at + i]!);
		}
	}
	return out;
}
export function quote(diff: FileDiffMetadata, old: boolean, from: number, to: number): string {
	const lines = numbered(diff, old);
	return Array.from({ length: to - from + 1 }, (_, i) => lines.get(from + i) ?? "").join("");
}
/** Where a note's lines are by now: the nearest place that reads the same. Over the file when they are gone. */
function lineNow(diff: FileDiffMetadata, { side, line, endLine, quote }: Lines): number {
	const lines = numbered(diff, side === "old");
	const long = endLine - line;
	let best = 0;
	for (const start of lines.keys()) {
		if (best && Math.abs(start + long - endLine) >= Math.abs(best - endLine)) continue;
		let text = "";
		for (let i = 0; i <= long; i++) text += lines.get(start + i) ?? "";
		if (text === quote) best = start + long;
	}
	return best;
}

/** What the outside sees of a part, before and after: only declarations, no bodies. */
export function Contracts({ symbols }: { symbols: Sym[] }) {
	const { index, open, view, annotate } = useDesk();
	const ready = usePoolReady();
	const colors = useColors();
	const viewer = useRef<CodeViewHandle<undefined, undefined>>(null);
	const items = useMemo<CodeViewItem<undefined>[]>(
		() =>
			symbols.map((s) => {
				const name = `${s.name}.${s.path.split(".").at(-1)}`;
				const side = (text: string | undefined, which: string) => ({
					name,
					contents: text ? `${text}\n` : "",
					cacheKey: `${s.id}:${which}:${text?.length ?? 0}`,
				});
				return {
					id: s.id,
					type: "diff",
					fileDiff: parseDiffFromFile(side(s.sigOld, "old"), side(s.sigNew, "new")),
				};
			}),
		[symbols],
	);
	// biome-ignore lint: `jump` says when
	useEffect(() => {
		if (ready && view.symbol)
			viewer.current?.scrollTo({ type: "item", id: view.symbol, align: "start", behavior: "smooth-auto" });
	}, [view.jump, ready]);
	if (!ready) return <div className="code" />;
	return (
		<CodeView
			ref={viewer}
			className="code contracts"
			items={items}
			options={{ ...OPTIONS, ...colors, hunkSeparators: "simple", disableLineNumbers: true }}
			renderCustomHeader={(item) => {
				const s = index.symbol.get(item.id)!;
				const callers = index.callers.get(s.id)?.length ?? 0;
				return (
					<div className="contract">
						<button type="button" className="to" data-change={s.change} onClick={() => open(s.id)}>
							{s.id.split("#")[1]}
						</button>
						<span className="kind">{s.kind === "const" ? "value" : s.kind}</span>
						<span className="used">
							{callers > 0 ? `used in ${callers} changed ${callers === 1 ? "place" : "places"}` : ""}
						</span>
						<button
							type="button"
							className="quiet"
							onClick={() => annotate({ kind: "symbol", part: index.partOf.get(s.path)!, symbol: s.id })}
						>
							Ask
						</button>
					</div>
				);
			}}
		/>
	);
}
