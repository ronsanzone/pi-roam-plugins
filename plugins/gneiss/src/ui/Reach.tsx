import { useEffect } from "react";
import { type Effect, QUIET, type Same, type Sure, said, type Touched, whoNotices } from "../model/findings.ts";
import { num } from "./bits.tsx";
import {
	Around,
	clock,
	files,
	lead,
	names,
	Page,
	Progress,
	Told,
	useFinds,
	useNow,
	useWork,
	Words,
} from "./Findings.tsx";
import { isClaim, useDesk } from "./state.tsx";

const SURE: Record<Sure, string> = {
	proven: "Proven in the code",
	likely: "Likely",
	unknown: "Can’t tell from here",
};

/** Where one goes back to from a page of it, and nowhere from the two lists. */
export function backFrom(page: string): string | undefined {
	if (page === "list" || page === "reach") return undefined;
	if (isClaim(page)) return /\.(reach|weigh)-/.test(page) ? "reach" : "list";
	if (page.startsWith("uses ")) return "uses";
	if (page === "uses" || page === "same" || page === "unsearched" || /^ask.*effects$/.test(page)) return "reach";
	return page === "left" ? "list" : undefined;
}

/** The way in. Without a reader it holds who uses what changed, so it is always there. */
export function ReachButton() {
	const { go, review } = useDesk();
	const { standing, live, reach } = useFinds();
	if (review.source.kind === "whole") return null;
	const n = standing.length;
	return (
		<button type="button" className="redraw" onClick={() => go({ finds: "reach" })}>
			Blast radius
			{n
				? `: ${num(n)} ${n === 1 ? "effect" : "effects"}${live && live.wants !== "faults" ? " so far" : ""}`
				: reach.read && !live
					? ": no effect found"
					: ""}
		</button>
	);
}

export function ReachPage({ what }: { what: string }) {
	const { finds } = useDesk();
	const one = finds.reached.find((e) => e.id === what);
	if (one?.kind === "effect") return <One key={one.id} effect={one} />;
	if (what === "same") return <Stays />;
	if (what === "unsearched") return <Unsearched />;
	if (what === "uses") return <UsesList />;
	if (what.startsWith("uses ")) return <UsesOf id={what.slice(5)} />;
	return <List />;
}

/** How sure it is, by a shape as well as a word. */
function How({ sure, wait }: { sure: Sure; wait?: boolean }) {
	return (
		<em className="sure" data-sure={wait ? "wait" : sure}>
			<i />
			{wait ? `${SURE[sure]}, not checked yet` : SURE[sure]}
		</em>
	);
}

function List() {
	const { go, finds, index, stopReading, uses, lookForUses } = useDesk();
	const { of, live, effects, stays, standing, unweighed, reach, faults } = useFinds();
	const now = useNow(live !== undefined);
	const { busy, failed, work } = useWork();
	useEffect(() => lookForUses(), [lookForUses]);
	const { read, newer, rest, last, through } = reach;
	const quiet = live !== undefined && now - live.touched > QUIET;
	const follows = live && live.wants !== "faults";
	const is = (e: Effect, ...who: Effect["who"][]) => said(e).sure !== "unknown" && who.includes(e.who);
	const ended = effects.filter((e) => of.get(e.id) === "fixed");
	const off = effects.filter((e) => ["dropped", "refused"].includes(of.get(e.id)!));
	const groups = [
		["People notice", standing.filter((e) => is(e, "customer", "admin"))],
		["Programs and other parts notice", standing.filter((e) => is(e, "outside", "system"))],
		["Can’t tell from here", standing.filter((e) => said(e).sure === "unknown")],
		["No longer so in the new code", ended],
		["Struck out", off],
	] as const;
	const cost = finds.passes.reduce((n, p) => n + p.readers.reduce((m, r) => m + r.cost, 0), 0);
	const next = newer ? "new" : rest.length ? "rest" : undefined;
	const wants = (next === "new" ? faults.newer : faults.rest.length > 0) ? "both" : "effects";
	const shut = stays.filter((s) => of.get(s.id) !== "refused").length;
	const unsearched = finds.passes.flatMap((p) => p.unsearched ?? []);
	const found = uses && !("failed" in uses) ? uses : undefined;
	const places = found?.groups.reduce((n, g) => n + g.count - g.tests, 0) ?? 0;
	return (
		<Page
			title="Blast radius"
			tabs="reach"
			back={null}
			foot={
				live ? (
					<>
						<p>
							{live.stopping ? "Stopping" : live.state === "checking" ? "Checking" : "Reading"},{" "}
							{clock(now - live.at)}
						</p>
						<button type="button" className="line" disabled={busy} onClick={() => work(() => stopReading(live))}>
							{quiet ? "End it" : "Stop"}
						</button>
					</>
				) : (
					<>
						{next && (
							<button type="button" className="main" onClick={() => go({ finds: `ask ${next} ${wants}` })}>
								{next === "new" ? "Read what is new" : "Read the rest"}
							</button>
						)}
						{unweighed.length > 0 && (
							<button
								type="button"
								className={next ? "line" : "main"}
								onClick={() => go({ finds: "ask check effects" })}
							>
								Check {unweighed.length === 1 ? "it" : `these ${unweighed.length}`}
							</button>
						)}
						{!next && !unweighed.length && (
							<button
								type="button"
								className={read ? "line" : "main"}
								onClick={() => go({ finds: read || faults.read ? "ask first effects" : "ask" })}
							>
								{read ? "Have it followed again" : "Have it followed by fresh eyes"}
							</button>
						)}
					</>
				)
			}
		>
			{failed && <p className="failed">{failed}</p>}
			{live ? (
				<Progress pass={live} />
			) : read && last ? (
				<>
					<Told pass={last} newer={newer} cost={cost} roles={["reach"]} />
					<p className="some">
						{names(last, ["reach"])} was shown {files(reach.shown.length)} of {num(index.file.size)}. It can miss
						an effect, and reading code is no proof of what happens when it runs.
					</p>
				</>
			) : (
				<>
					<h1>What this change reaches</h1>
					<p className="soft">
						Below is what the code alone shows. An agent that did not write the change can follow it further, to
						what people and other programs notice.
					</p>
				</>
			)}
			{read && !live && standing.length === 0 && (
				<h1>
					{through
						? "No effect found for people or for programs outside"
						: "No effect so far, but it was not followed to the end"}
				</h1>
			)}
			{groups.map(([title, list]) =>
				list.length ? (
					<div key={title}>
						<h3>{title}</h3>
						<ul className="finds-rows">
							{list.map((e) => (
								<Row key={e.id} effect={e} />
							))}
						</ul>
					</div>
				) : null,
			)}
			<ul className="finds-rows apart">
				{(read || (follows && stays.length > 0)) && (
					<li>
						<button type="button" onClick={() => go({ finds: "same" })}>
							<b>Stays the same</b>
							<span>
								{shut ? `${shut} ${shut === 1 ? "thing" : "things"} one might fear` : "Nothing was named"}
							</span>
						</button>
					</li>
				)}
				{read && !live && (
					<li>
						<button type="button" onClick={() => go({ finds: "unsearched" })}>
							<b>Not searched</b>
							<span>
								{unsearched.length || rest.length
									? `${[rest.length > 0 && `${files(rest.length)} with no room`, unsearched.length > 0 && `${unsearched.length} ${unsearched.length === 1 ? "thing" : "things"} the reader left out`].filter(Boolean).join(", ")}. An effect there would be missing here`
									: "The reader named nothing"}
							</span>
						</button>
					</li>
				)}
				<li>
					<button type="button" disabled={!found?.groups.length} onClick={() => go({ finds: "uses" })}>
						<b>Uses that did not change</b>
						<span>
							{uses === undefined
								? "Looking through the code"
								: "failed" in uses
									? uses.failed
									: !uses.groups.length
										? `None found in ${files(uses.files)}`
										: `${places} ${places === 1 ? "place uses" : "places use"} what changed, in ${files(uses.files)}${uses.lacking ? ` looked through. ${files(uses.lacking)} of this clone are not here yet` : " looked through"}`}
						</span>
					</button>
				</li>
			</ul>
		</Page>
	);
}

function Row({ effect }: { effect: Effect }) {
	const { go, followed } = useDesk();
	const { of } = useFinds();
	const stands = of.get(effect.id)!;
	const { title, sure } = said(effect);
	const { again, check } = effect;
	const at = followed[effect.id]?.state;
	const word =
		stands === "refused"
			? check!.why
			: stands === "dropped"
				? "You said it doesn’t hold"
				: stands === "fixed"
					? again!.why
					: again
						? `${again.state === "still" ? "Still so" : "Partly different"}. ${again.why}`
						: at === "edited" || at === "gone"
							? "The code here changed since"
							: undefined;
	return (
		<li data-state={stands === "refused" || stands === "dropped" ? "off" : undefined}>
			<button type="button" onClick={() => go({ finds: effect.id })}>
				<b>
					<Words text={title} />
				</b>
				{stands !== "refused" && stands !== "dropped" && stands !== "fixed" && (
					<How sure={sure} wait={stands === "unchecked"} />
				)}
				{word && (
					<span>
						<Words text={word} />
					</span>
				)}
			</button>
		</li>
	);
}

// ---- one of them

function One({ effect }: { effect: Effect }) {
	const { go, decide, index, notes, setOpenNote, followed } = useDesk();
	const { of, standing, live } = useFinds();
	const { busy, failed, work } = useWork();
	const stands = of.get(effect.id)!;
	const { title, who, when, before, after, sure, rests, places, causes } = said(effect);
	const { check, again } = effect;
	const at = followed[effect.id];
	const note = effect.note && notes.find((n) => n.id === effect.note);
	const position = standing.findIndex((e) => e.id === effect.id);
	const word = (does: "keep" | "drop" | "undo") => work(() => decide({ ...effect, places: lead(effect, at) }, does));
	const around = (list: typeof places, first: number) =>
		list.map((p, i) => {
			const part = index.partOf.get(p.path);
			const here = first + i === 0 && at ? at.line : p.line;
			return (
				<Around
					key={`${p.path}:${p.side}:${p.line}`}
					place={p}
					tag={p.changed ? (p.side === "old" ? "gone" : "new") : "did not change"}
					show={
						part
							? () =>
									go({
										...{ part, path: p.path, symbol: undefined, tab: "code", from: effect.id },
										at: { line: here, side: p.side },
									})
							: undefined
					}
				/>
			);
		});
	return (
		<Page
			title="Effect"
			back="reach"
			count={position >= 0 ? `${position + 1} of ${standing.length}` : undefined}
			foot={
				<>
					{failed && <p className="failed">Not kept: {failed}</p>}
					{stands === "open" || stands === "unchecked" ? (
						<>
							<button type="button" className="line" disabled={busy} onClick={() => word("drop")}>
								Doesn’t hold
							</button>
							<button
								type="button"
								className="line keep"
								disabled={busy || stands === "unchecked"}
								onClick={() => word("keep")}
							>
								{stands === "unchecked" ? (
									live ? (
										"Being checked"
									) : (
										"Not checked"
									)
								) : (
									<>
										<span>Not meant: </span>
										keep as note
									</>
								)}
							</button>
						</>
					) : stands === "kept" ? (
						<>
							<p>Kept as a note</p>
							{note && (
								<button
									type="button"
									className="line"
									onClick={() => {
										const a = note.anchor;
										if (a.kind === "lines")
											go({
												...{ part: index.partOf.get(a.path), path: a.path, symbol: undefined, tab: "code" },
												from: effect.id,
											});
										setOpenNote(note.id);
									}}
								>
									Open the note
								</button>
							)}
							<button type="button" className="line" disabled={busy} onClick={() => word("undo")}>
								Undo
							</button>
						</>
					) : stands === "dropped" ? (
						<>
							<p>Struck out. It won’t come back</p>
							<button type="button" className="line" disabled={busy} onClick={() => word("undo")}>
								Undo
							</button>
						</>
					) : stands === "refused" ? (
						<>
							<p>Refused by the check</p>
							<button type="button" className="line" disabled={busy} onClick={() => word("keep")}>
								Keep as note all the same
							</button>
						</>
					) : null}
				</>
			}
		>
			<article className="one effect">
				<div className="what">
					<p className="meta">
						<How sure={sure} wait={stands === "unchecked"} />
						<span>For {whoNotices(who)}</span>
					</p>
					<h2>
						<Words text={title} />
					</h2>
					{again && (
						<p className="again" data-state={again.state === "fixed" ? "fixed" : undefined}>
							<b>{{ fixed: "No longer so.", still: "Still so.", partly: "Partly different." }[again.state]}</b>{" "}
							<Words text={again.why} />
						</p>
					)}
					{!again && (at?.state === "edited" || at?.state === "gone") && (
						<p className="again">
							<b>The code here changed since.</b> Whether it is still so, no one has looked.
						</p>
					)}
				</div>
				<div className="how">
					<h3>When</h3>
					<p>
						<Words text={when} />
					</p>
					<h3>Before</h3>
					<p>
						<Words text={before} />
					</p>
					<h3>Now</h3>
					<p>
						<Words text={after} />
					</p>
					{rests && sure !== "proven" && (
						<>
							<h3>{sure === "likely" ? "It rests on" : "What would settle it"}</h3>
							<p>
								<Words text={rests} />
							</p>
						</>
					)}
					{check && (
						<>
							<h3>{check.right ? "Put right by the check" : "What the check says"}</h3>
							<p>
								<Words text={check.why} />
							</p>
						</>
					)}
					{stands === "open" && <p className="soft">If this is meant, there is nothing to do.</p>}
				</div>
				<div className="where">
					<h3>These lines cause it</h3>
					{around(places.slice(0, causes), 0)}
					{places.length > causes && (
						<>
							<h3>It gets there through</h3>
							{around(places.slice(causes), causes)}
						</>
					)}
				</div>
			</article>
		</Page>
	);
}

// ---- what stays, and what nobody looked at

function Stays() {
	const { of, stays } = useFinds();
	const some = (is: (s: Same) => boolean) => stays.filter(is);
	const groups = [
		["", some((s) => ["open", "unchecked", "kept"].includes(of.get(s.id)!))],
		["Not so any more in the new code", some((s) => of.get(s.id) === "fixed")],
		["Does change, says the check", some((s) => of.get(s.id) === "refused")],
	] as const;
	return (
		<Page title="Stays the same" back="reach">
			<p className="soft">What one might fear this changes, and the code says it does not.</p>
			{groups.map(([title, list]) =>
				list.length ? (
					<div key={title}>
						{title && <h3>{title}</h3>}
						{list.map((s) => {
							const [place] = s.places;
							const stands = of.get(s.id);
							return (
								<div key={s.id} className="stay">
									<p>
										<Words text={said(s).title} />
									</p>
									{stands === "unchecked" && <p className="soft">Not checked yet</p>}
									{(stands === "refused" || stands === "fixed") && (
										<p className="soft">
											<Words text={(stands === "refused" ? s.check : s.again)!.why} />
										</p>
									)}
									{place && <Around place={place} show={undefined} />}
								</div>
							);
						})}
					</div>
				) : null,
			)}
			{stays.length === 0 && <p>The reader named nothing.</p>}
		</Page>
	);
}

function Unsearched() {
	const { finds } = useDesk();
	const { rest, tests } = useFinds().reach;
	const unsearched = [...new Set(finds.passes.flatMap((p) => p.unsearched ?? []))];
	const groups = [
		["The reader says it did not look at", unsearched],
		["No room for them", rest],
		["Tests: named, not shown", tests],
	] as const;
	return (
		<Page title="Not searched" back="reach">
			<p className="soft">
				An effect there would be missing here. Nor can anybody tell from the code how many people it concerns, what
				is in the stored data, or what is running.
			</p>
			{groups.map(([title, list]) =>
				list.length ? (
					<div key={title}>
						<h3>{title}</h3>
						<ul className="finds-rows stated">
							{list.slice(0, 300).map((u) => (
								<li key={u}>
									<Words text={u} />
								</li>
							))}
						</ul>
					</div>
				) : null,
			)}
		</Page>
	);
}

// ---- who uses what changed, by the code alone

const WHY: Record<Touched["why"], string> = {
	gone: "is gone, and is still named",
	entry: "is gone from it, and is still named",
	contract: "takes or gives something else",
	inside: "works differently inside",
};
const Name = ({ of: { name, entry } }: { of: Touched }) => (
	<>
		<code>{entry ?? name}</code>
		{entry && (
			<>
				{" "}
				of <code>{name}</code>
			</>
		)}
	</>
);

function useUses() {
	const { uses, lookForUses } = useDesk();
	useEffect(() => lookForUses(), [lookForUses]);
	return uses && !("failed" in uses) ? uses : undefined;
}

function UsesList() {
	const { go } = useDesk();
	const uses = useUses();
	return (
		<Page title="Uses that did not change" back="reach">
			<p className="soft">
				Places that use what changed, on lines the change did not touch. By name and import, without a model:
				whether each still fits is yours to see.
			</p>
			{!uses && <p>Looking through the code…</p>}
			<ul className="finds-rows apart">
				{uses?.groups.map((g) => (
					<li key={g.id}>
						<button type="button" onClick={() => go({ finds: `uses ${g.id}` })}>
							<b>
								<Name of={g} /> {WHY[g.why]}
							</b>
							<span>
								{num(g.count - g.tests)} {g.count - g.tests === 1 ? "place" : "places"}
								{g.tests > 0 && `, and ${num(g.tests)} in tests`}
							</span>
						</button>
					</li>
				))}
			</ul>
		</Page>
	);
}

function UsesOf({ id }: { id: string }) {
	const { go, index } = useDesk();
	const uses = useUses();
	const group = uses?.groups.find((g) => g.id === id);
	if (!group) return <UsesList />;
	const open = (path: string, line: number, side: "old" | "new") => {
		const part = index.partOf.get(path);
		return part
			? () => go({ ...{ part, path, symbol: undefined, tab: "code", from: `uses ${id}` }, at: { line, side } })
			: undefined;
	};
	const change = open(group.path, group.line, group.side);
	return (
		<Page
			title="Uses that did not change"
			back="uses"
			foot={
				change && (
					<button type="button" className="line" onClick={change}>
						Open what changed
					</button>
				)
			}
		>
			<h2>
				<Name of={group} /> {WHY[group.why]}
			</h2>
			{group.uses.map((u) => (
				<Around
					key={`${u.path}:${u.line}`}
					place={{ path: u.path, side: "new", line: u.line, quote: u.text }}
					tag={[u.in, u.test && "test"].filter(Boolean).join(", ")}
					show={open(u.path, u.line, "new")}
				/>
			))}
			{group.count > group.uses.length && <p className="soft">and {num(group.count - group.uses.length)} more</p>}
		</Page>
	);
}
