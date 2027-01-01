import { useMemo, useState } from "react";
import { isDocument } from "../../model/blocks.ts";
import type { Sym } from "../../model/types.ts";
import { Count, Mark, Ring } from "../bits.tsx";
import { Words } from "../Findings.tsx";
import { type Index, useDesk } from "../state.tsx";
import { Code, Contracts } from "./Code.tsx";
import { Docs, documentsOf } from "./Doc.tsx";

/** What to read first in a part: the code that carries it, then its tests, then what a tool wrote. */
export function readingOrder(paths: string[], index: Index): string[] {
	const heat = (path: string) => {
		const file = index.file.get(path)!;
		const uses = (index.symbolsOf.get(path) ?? []).reduce((n, s) => n + (index.callers.get(s.id)?.length ?? 0), 0);
		return (file.noise ? -1e7 : 0) + (file.test ? -1e6 : 0) + file.add + file.del + uses * 8;
	};
	return [...paths].sort((a, b) => heat(b) - heat(a));
}

export function Reader() {
	const { atlas, index, view, go, goTo, here, next, annotate, read, states, markRead, inDoc } = useDesk();
	const part = index.part.get(view.part!)!;
	const [split, setSplit] = useState(false);
	const [whole, setWhole] = useState(false);
	const { stop, name, files } = here!;
	const list = files.join("\n");
	// The same files are the same list, or the code would be laid out anew each time.
	const paths = useMemo(() => readingOrder(list.split("\n").filter(Boolean), index), [list, index]);
	const contracts = useMemo(() => {
		const weight = (s: Sym) =>
			(index.callers.get(s.id)?.length ?? 0) * 10 +
			(s.change === "modified" ? 8 : 0) +
			(s.change === "removed" ? -5 : 0);
		return paths
			.flatMap((p) => index.symbolsOf.get(p) ?? [])
			.filter((s) => s.exported && s.sigOld !== s.sigNew && !s.movedFrom)
			.sort((a, b) => weight(b) - weight(a));
	}, [paths, index]);
	const inward = atlas.links.filter((l) => l.to === part.id);
	const outward = atlas.links.filter((l) => l.from === part.id);
	const changed = useMemo(() => paths.filter((p) => states.get(p) === "changed"), [paths, states]);
	// What was new and is read by now stays in sight until one leaves, or it would be gone under the finger.
	const open = stop?.id ?? part.id;
	const [news, setNews] = useState<{ part: string; files: string[] }>({ part: open, files: changed });
	const held = news.part === open ? news.files.filter((f) => paths.includes(f)) : [];
	const fresh = [...held, ...changed.filter((f) => !held.includes(f))];
	if (news.part !== open || fresh.length !== held.length) setNews({ part: open, files: fresh });
	const docs = useMemo(() => documentsOf(paths), [paths]);
	const only = docs.length > 0 && paths.every((p) => docs.includes(p) || index.file.get(p)!.noise !== undefined);
	const tab = inDoc
		? "doc"
		: view.tab === "since" && fresh.length
			? "since"
			: view.tab === "contracts" && contracts.length
				? "contracts"
				: "code";
	const rest = paths.length - fresh.length;
	const allRead = files.every((f) => read.has(f));
	const why = stop?.why.join(". ") || part.summary;
	const more = part.watch || inward.length > 0 || outward.length > 0 || (stop && part.summary);

	return (
		<section className="reader" data-whole={whole || undefined}>
			<header>
				<div className="title">
					<h2>{name}</h2>
					{stop ? <span className="mark" /> : <Mark change={part.change} />}
					<button type="button" className="quiet" onClick={() => annotate({ kind: "part", part: part.id })}>
						Note
					</button>
					<button
						type="button"
						className="quiet"
						onClick={() => {
							markRead(files, !allRead);
							// On the way, what is read leads to what is not.
							if (!stop || allRead) return;
							next ? goTo(next) : go({ part: undefined, first: true });
						}}
					>
						{allRead ? "Not read" : "All read"}
					</button>
					<button
						type="button"
						className="quiet"
						onClick={() => go({ part: undefined, symbol: undefined, path: undefined })}
					>
						Close
					</button>
				</div>
				{(why || more) && (
					// Where there is little room it takes a line or two, and a tap shows the rest.
					<div className="gist">
						{why && (
							<p>
								<Words text={why} />
							</p>
						)}
						{more && (
							<button type="button" className="redraw" onClick={() => setWhole(!whole)}>
								{whole ? "Less" : "More"}
							</button>
						)}
					</div>
				)}
				<div className="about">
					{stop && part.summary && (
						<p>
							<b>{part.name}.</b> {part.summary}
						</p>
					)}
					{part.watch && (
						<button
							type="button"
							className="watch"
							onClick={() => annotate({ kind: "part", part: part.id }, part.watch)}
						>
							<span>{part.watch}</span>
							<em>Ask this</em>
						</button>
					)}
					<Ways label="From" links={inward.map((l) => ({ id: l.from, label: l.label, change: l.change }))} />
					<Ways label="To" links={outward.map((l) => ({ id: l.to, label: l.label, change: l.change }))} />
				</div>
				<nav>
					{docs.length > 0 && only && (
						<button type="button" data-on={tab === "doc" || undefined} onClick={() => go({ tab: "doc" })}>
							{docs.length === 1 ? "Document" : "Documents"} {docs.length > 1 && <small>{docs.length}</small>}
						</button>
					)}
					{fresh.length > 0 && !only && (
						<button type="button" data-on={tab === "since" || undefined} onClick={() => go({ tab: "since" })}>
							Since you read it <small>{fresh.length}</small>
						</button>
					)}
					{contracts.length > 0 && (
						<button
							type="button"
							data-on={tab === "contracts" || undefined}
							onClick={() => go({ tab: "contracts" })}
						>
							Contracts <small>{contracts.length}</small>
						</button>
					)}
					<button type="button" data-on={tab === "code" || undefined} onClick={() => go({ tab: "code" })}>
						{only ? "Source" : fresh.length > 0 ? "All code" : "Code"} <small>{paths.length}</small>
					</button>
					{docs.length > 0 && !only && (
						<button type="button" data-on={tab === "doc" || undefined} onClick={() => go({ tab: "doc" })}>
							Documents <small>{docs.length}</small>
						</button>
					)}
					<span />
					{tab !== "contracts" && tab !== "doc" && (
						<button type="button" className="quiet split" onClick={() => setSplit(!split)}>
							{split ? "Unified" : "Split"}
						</button>
					)}
				</nav>
			</header>
			<div className="body">
				<Outline paths={paths} />
				{tab === "doc" ? (
					<Docs paths={docs} />
				) : tab === "contracts" ? (
					<Contracts symbols={contracts} />
				) : tab === "since" ? (
					<div className="sincecode">
						<Code key="since" paths={fresh} split={split} since />
						{rest > 0 && (
							<p>
								{rest === 1 ? "One other file" : `${rest} other files`} here{" "}
								{paths.every((p) => read.has(p) || fresh.includes(p)) ? "as you read" : "not changed since"}{" "}
								{rest === 1 ? "it" : "them"}.
							</p>
						)}
					</div>
				) : (
					<Code key="all" paths={paths} split={split} />
				)}
			</div>
		</section>
	);
}

function Ways({ label, links }: { label: string; links: { id: string; label: string; change: string }[] }) {
	const { index, go } = useDesk();
	if (!links.length) return null;
	return (
		<div className="ways">
			<span>{label}</span>
			{links.map((l) => (
				<button
					type="button"
					key={l.id}
					data-change={l.change}
					title={l.label}
					onClick={() => go({ part: l.id, path: undefined, symbol: undefined, tab: "contracts" })}
				>
					{index.part.get(l.id)!.name}
				</button>
			))}
		</div>
	);
}

/** The part's files with what changed in them; the open file's symbols listed. */
function Outline({ paths }: { paths: string[] }) {
	const { index, view, go, open, read, states, since } = useDesk();
	const names = useMemo(() => shortNames(paths), [paths]);
	return (
		<div className="outline">
			{paths.map((path) => {
				const file = index.file.get(path)!;
				const symbols = (index.symbolsOf.get(path) ?? [])
					.filter((s) => s.kind !== "method")
					.sort((a, b) => b.add + b.del - a.add - a.del);
				const on = view.path === path;
				return (
					<div
						key={path}
						data-read={read.has(path) || undefined}
						data-dull={file.test || file.noise !== undefined || undefined}
					>
						<button
							type="button"
							className="file"
							data-on={on || undefined}
							data-change={file.change}
							title={path}
							onClick={() =>
								go({
									path,
									symbol: undefined,
									tab: isDocument(path) ? "doc" : states.get(path) === "changed" ? "since" : "code",
								})
							}
						>
							<Ring state={states.get(path)!} />
							<span>{names.get(path)}</span>
							<Count add={(since.get(path) ?? file).add} del={(since.get(path) ?? file).del} />
						</button>
						{(on || paths.length < 6) &&
							symbols.slice(0, 40).map((s) => (
								<button
									type="button"
									key={s.id}
									className="sym"
									data-on={view.symbol === s.id || undefined}
									data-change={s.change}
									onClick={() => open(s.id)}
								>
									{s.name}
								</button>
							))}
					</div>
				);
			})}
		</div>
	);
}

/** File names, with their folder where two would read the same. */
function shortNames(paths: string[]): Map<string, string> {
	const base = (p: string) => p.split("/").at(-1)!;
	const seen = Map.groupBy(paths, base);
	return new Map(paths.map((p) => [p, seen.get(base(p))!.length > 1 ? p.split("/").slice(-3).join("/") : base(p)]));
}
