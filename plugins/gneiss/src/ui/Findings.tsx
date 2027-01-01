import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
	byWeight,
	type Finding,
	LIVE,
	type Model,
	type Offer,
	type Pass,
	type Place,
	QUIET,
	type Standing,
	said,
	scopeOf,
	standingOf,
} from "../model/findings.ts";
import { num, Prose } from "./bits.tsx";
import type { Asked } from "./host.ts";
import { useDesk } from "./state.tsx";

const files = (n: number) => `${num(n)} ${n === 1 ? "file" : "files"}`;
const lines = (n: number) => `${num(n)} ${n === 1 ? "line" : "lines"}`;
const plain = (error: Error) => error.message.replace(/^gneiss: /, "");
const WEIGHT = { serious: "Serious", ordinary: "Ordinary", small: "Small" };

/** What there is of it, sorted by where it stands. */
export function useFinds() {
	const { finds, notes, review, index } = useDesk();
	return useMemo(() => {
		const { passes, findings } = finds;
		const there = new Set(notes.map((n) => n.id));
		const of = new Map<string, Standing>(findings.map((f) => [f.id, standingOf(f, (n) => there.has(n))]));
		const some = (...which: Standing[]) => findings.filter((f) => which.includes(of.get(f.id)!)).sort(byWeight);
		const last = passes.at(-1);
		const live = LIVE(last) ? last : undefined;
		const code = `${review.source.base} ${review.source.tree}`;
		const scope = scopeOf(review.source.scope);
		const read = passes.filter((p) => p.state !== "failed" && p.read.length > 0 && p.scope === scope);
		const seen = new Set(read.flatMap((p) => p.read));
		const still = (paths: string[]) => [...new Set(paths)].filter((p) => index.file.has(p));
		// What had no room, and has not been read since.
		const rest = still(read.flatMap((p) => p.left.full)).filter((p) => !seen.has(p));
		const tests = still(read.flatMap((p) => p.left.tests));
		const open = some("open");
		const waiting = some("unchecked");
		const order = [...open, ...waiting, ...some("fixed", "kept", "done", "dropped", "refused")];
		return {
			...{ of, some, last, live, open, waiting, order, rest, tests },
			/** So much of it as is open was read. */
			read: read.length > 0,
			/** The code went on since it was read. */
			newer: live === undefined && read.length > 0 && read.at(-1)!.code !== code,
			count: findings.filter((f) => of.get(f.id) !== "same").length,
		};
	}, [finds, notes, review, index]);
}

/** The way in, in words that say how far it is. */
export function FindsButton({ main }: { main: boolean }) {
	const { go, review, finds } = useDesk();
	const { live, open, waiting, newer, count } = useFinds();
	// All of the code is no change that anybody could have made a mistake in.
	if (review.source.kind === "whole") return null;
	const to = finds.passes.length ? "list" : "ask";
	const calls = main && open.length > 0;
	return (
		<button type="button" className={calls ? "main" : "redraw"} onClick={() => go({ finds: to })}>
			{finds.passes.length === 0
				? "Have it read by fresh eyes"
				: live
					? `Fresh eyes are reading${count ? `: ${count} so far` : ""}`
					: open.length + waiting.length
						? `Findings: ${open.length + waiting.length} to decide`
						: newer
							? "Findings: the code went on"
							: count
								? "Findings"
								: "Fresh eyes found none"}
		</button>
	);
}

/** One thing at a time, over all of the map. */
export function FindingsPage() {
	const { view, finds } = useDesk();
	const what = view.finds!;
	const one = finds.findings.find((f) => f.id === what);
	if (one) return <One key={one.id} finding={one} />;
	if (what.startsWith("ask")) return <Ask key={what} kind={(what.slice(4) || "first") as Asked["kind"]} />;
	return what === "left" ? <NotRead /> : <List />;
}

function Page({
	title,
	count,
	back = "list",
	foot,
	children,
}: {
	title: string;
	count?: string | undefined;
	/** Where the arrow leads; `null` where there is nothing before it. */
	back?: string | null;
	foot?: ReactNode;
	children: ReactNode;
}) {
	const { go } = useDesk();
	return (
		<section className="finds" aria-label={title}>
			<header>
				{back === null ? null : (
					<button type="button" className="back" aria-label="Back" onClick={() => go({ finds: back })}>
						<svg viewBox="0 0 12 20" aria-hidden="true">
							<path d="M10 2 2 10l8 8" />
						</svg>
					</button>
				)}
				<b>{title}</b>
				{count && <span>{count}</span>}
				<button type="button" className="quiet" onClick={() => go({ finds: undefined })}>
					Close
				</button>
			</header>
			<div className="finds-body">
				<div>{children}</div>
			</div>
			{foot && <footer>{foot}</footer>}
		</section>
	);
}

/** Runs what may fail, once at a time. */
function useWork() {
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState<string>();
	const work = (what: () => Promise<void>) => {
		if (busy) return;
		setBusy(true);
		setFailed(undefined);
		what().then(
			() => setBusy(false),
			(error: Error) => {
				setBusy(false);
				setFailed(plain(error));
			},
		);
	};
	return { busy, failed, work };
}

// ---- before they read

const TITLES = {
	first: "Agents that did not write this read it",
	new: "What is new gets read",
	rest: "The rest gets read",
	check: "What was found gets checked",
};
const ABOUT = {
	first: "They look for what goes wrong. They only read: nothing of the code is run. What they find is checked by another one, and waits for your word.",
	new: "They look at only the new edits. One says of each finding that is not settled whether it is fixed or still there.",
	rest: "These files had no room the last time.",
	check: "One that made none of these findings tries to refute each.",
};

/** Whom one chose and has not sent yet: Pi puts the page up anew when a phone is turned. */
const choices = new Map<string, Asked>();

function Ask({ kind }: { kind: Asked["kind"] }) {
	const { offer, readBy, go, finds, review } = useDesk();
	const chosen = `${review.place} ${kind}`;
	const [asked, setAsked] = useState<Asked>(() => choices.get(chosen) ?? { kind });
	const [told, setTold] = useState<Offer>();
	const [failed, setFailed] = useState<string>();
	const [name] = useState(() => crypto.randomUUID());
	const start = useWork();
	// biome-ignore lint: when something else is asked for
	useEffect(() => {
		let over = false;
		setFailed(undefined);
		choices.set(chosen, asked);
		offer(asked).then(
			(now) => !over && setTold(now),
			(error: Error) => !over && setFailed(plain(error)),
		);
		return () => {
			over = true;
		};
	}, [asked]);
	const key = (m: Model | undefined) => (m ? `${m.provider} ${m.model}` : "");
	const pick = (value: string) => told?.models.find((m) => key(m) === value);
	const choose = (to: Partial<Asked>) =>
		setAsked((was) => ({
			...was,
			...(told?.first ? { first: told.first } : {}),
			...(told?.second ? { second: told.second } : { one: true }),
			...to,
		}));
	const back = finds.passes.length ? "list" : null;
	const { plan, first, second } = told ?? {};
	const nothing = plan && !plan.slices.length && kind !== "check" && kind !== "new";
	const who = second ? `${first!.name} and ${second.name}` : first?.name;
	return (
		<Page
			title="Fresh eyes"
			back={back}
			foot={
				<button
					type="button"
					className="main"
					disabled={!told || nothing || start.busy}
					onClick={() =>
						start.work(async () => {
							await readBy(
								{ kind, first: told!.first!, ...(told!.second ? { second: told!.second } : { one: true }) },
								name,
							);
							choices.delete(chosen);
							go({ finds: "list" });
						})
					}
				>
					{start.busy ? "Starting" : "Start"}
				</button>
			}
		>
			<h1>{TITLES[kind]}</h1>
			<p className="soft">{ABOUT[kind]}</p>
			{failed && <p className="failed">{failed}</p>}
			{start.failed && <p className="failed">Not started: {start.failed}</p>}
			{!told && !failed && <p className="soft">Working out what it takes…</p>}
			{told && plan && (
				<>
					<h3>Who reads</h3>
					<label className="who">
						<select
							aria-label="First model"
							value={key(first)}
							onChange={(e) => choose({ first: pick(e.target.value)!, one: !second })}
						>
							{told.models.map((m) => (
								<option key={key(m)} value={key(m)}>
									{m.name}
								</option>
							))}
						</select>
					</label>
					{kind !== "check" ? (
						<label className="who">
							<select
								aria-label="Second model"
								value={key(second)}
								onChange={(e) => {
									const to = pick(e.target.value);
									setAsked({ kind, first: first!, ...(to ? { second: to } : { one: true }) });
								}}
							>
								<option value="">No second one</option>
								{told.models
									.filter((m) => key(m) !== key(first))
									.map((m) => (
										<option key={key(m)} value={key(m)}>
											and {m.name}
										</option>
									))}
							</select>
						</label>
					) : null}
					{told.alone && <p className="soft">{told.alone}</p>}
					<h3>What it sends</h3>
					{kind === "check" ? (
						<p>
							The findings that were not checked, and what the reader opens of the repository, to {first!.name}.
						</p>
					) : nothing ? (
						<p>There is no code in it for them to read.</p>
					) : (
						<p>
							{plan.lines
								? `${lines(plan.lines)} of the change in ${files(plan.slices.flat().length)}`
								: "The open findings"}
							, and what the readers open of the repository, to {who}.
						</p>
					)}
					<LeftOut plan={plan} />
					<h3>What it takes</h3>
					<p>
						About {told.minutes[0]} to {told.minutes[1]} minutes, and {dollars(told.dollars)} at list price. On a
						subscription it counts as use.
					</p>
				</>
			)}
		</Page>
	);
}
const dollars = (n: number) => (n < 0.1 ? "less than $0.10" : `about $${n < 2 ? n.toFixed(2) : `${n.toFixed(1)}0`}`);

/** What they will not see, or did not. */
function LeftOut({ plan: { left, slices } }: { plan: Pick<Offer["plan"], "left" | "slices"> }) {
	const said = [
		left.full.length > 0 &&
			`No room for ${files(left.full.length)} with ${lines(left.lines)}. You can have them read after.`,
		left.partly.length > 0 && `Shown in part, as they are long: ${some(left.partly)}.`,
		left.tests.length > 0 &&
			`${left.tests.length === 1 ? "One test is" : `${num(left.tests.length)} tests are`} named and not shown.`,
		left.generated > 0 && `Left out: ${files(left.generated)} a tool wrote.`,
		left.shut.length > 0 && `Never sent, as git ignores them or they hold keys: ${some(left.shut)}.`,
		slices.length > 1 && `It is large: ${slices.length} of each model share it.`,
	].filter(Boolean);
	return said.length ? <p className="soft">{said.join(" ")}</p> : null;
}
const some = (paths: string[]) =>
	`${paths
		.slice(0, 3)
		.map((p) => p.split("/").at(-1))
		.join(", ")}${paths.length > 3 ? ` and ${num(paths.length - 3)} more` : ""}`;

// ---- what there is

/** The time, again every few seconds while somebody reads. */
function useNow(on: boolean): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (!on) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [on]);
	return Math.max(now, on ? 0 : Date.now());
}
const clock = (ms: number) => {
	const s = Math.max(0, Math.round(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const names = (pass: Pass) => {
	const all = [...new Set(pass.readers.filter((r) => r.role !== "check").map((r) => r.model.name))];
	return all.length ? all.join(" and ") : pass.first.name;
};

function List() {
	const { go, finds, stopReading } = useDesk();
	const { some, last, live, open, waiting, newer, rest, tests, count, read } = useFinds();
	const now = useNow(live !== undefined);
	const { busy, failed, work } = useWork();
	const quiet = live !== undefined && now - live.touched > QUIET;
	const todo = open.length + (live ? 0 : waiting.length);
	const groups = [
		[
			open.some((f) => f.again) ? "Still to decide" : open.length || !live ? "To decide" : "Found so far",
			[...open, ...waiting],
		],
		["Fixed in the new code", some("fixed")],
		["Kept as notes", some("kept")],
		["Not a problem", some("dropped")],
		["Refused by the check", some("refused")],
		["Settled", some("done")],
	] as const;
	const cost = finds.passes.reduce((n, p) => n + p.readers.reduce((m, r) => m + r.cost, 0), 0);
	const next = newer ? "new" : rest.length ? "rest" : undefined;
	return (
		<Page
			title="Findings"
			back={null}
			count={count ? num(count) : undefined}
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
							<button
								type="button"
								className={todo ? "line" : "main"}
								onClick={() => go({ finds: `ask ${next}` })}
							>
								{next === "new" ? "Read what is new" : "Read the rest"}
							</button>
						)}
						{waiting.length > 0 && !open.length && (
							<button type="button" className="main" onClick={() => go({ finds: "ask check" })}>
								Check {waiting.length === 1 ? "it" : `these ${waiting.length}`}
							</button>
						)}
						{open.length > 0 && (
							<button type="button" className="main" onClick={() => go({ finds: open[0]!.id })}>
								Decide on {open.length}
							</button>
						)}
						{!next && !todo && last && (
							<button type="button" className="line" onClick={() => go({ finds: "ask" })}>
								{read ? "Have it read again" : "Have this read"}
							</button>
						)}
					</>
				)
			}
		>
			{failed && <p className="failed">{failed}</p>}
			{quiet && (
				<p className="failed">No word from the readers for {Math.round((now - live.touched) / 60_000)} minutes.</p>
			)}
			{live ? <Progress pass={live} /> : last && <Told pass={last} newer={newer} cost={cost} found={count} />}
			{groups.map(([title, list]) =>
				list.length ? (
					<div key={title}>
						<h3>{title}</h3>
						<Rows list={list} />
					</div>
				) : null,
			)}
			{last && !live && (
				<ul className="finds-rows apart">
					<li>
						<button type="button" onClick={() => go({ finds: "left" })}>
							<b>What was not read</b>
							<span>{notRead(finds.passes, rest, tests)}</span>
						</button>
					</li>
				</ul>
			)}
		</Page>
	);
}
const notRead = (passes: Pass[], rest: string[], tests: string[]) => {
	const all = [
		rest.length > 0 && `${files(rest.length)} with no room`,
		tests.length > 0 && files(tests.length).replace("file", "test file"),
		passes.some((p) => p.unseen.length) && "what the readers say they left out",
	].filter((w) => w !== false);
	const last = all.pop() ?? "what the readers were not shown";
	const words = all.length ? `${all.join(", ")} and ${last}` : last;
	return `${words[0]!.toUpperCase()}${words.slice(1)}`;
};

function Progress({ pass }: { pass: Pass }) {
	const STATE = { waiting: "waits", reading: "", done: "done", stopped: "stopped", failed: "could not go on" };
	return (
		<ul className="readers" aria-live="polite">
			{pass.readers.map((r) => (
				<li key={r.id} data-state={r.state}>
					<i />
					<b>{r.model.name}</b>
					<span>
						{r.state === "reading"
							? r.doing
								? `${r.role === "check" ? "checks" : "reads"} ${r.doing}`
								: r.role === "check"
									? `checks ${r.claims} ${r.claims === 1 ? "finding" : "findings"}`
									: r.files
										? `reads ${files(r.files)}`
										: "reads"
							: `${STATE[r.state]}${r.why ? `: ${r.why}` : ""}`}
					</span>
				</li>
			))}
			{pass.alone && <li className="soft">{pass.alone}</li>}
		</ul>
	);
}

function Told({ pass, newer, cost, found }: { pass: Pass; newer: boolean; cost: number; found: number }) {
	const at = new Date(pass.ended ?? pass.at);
	const today = at.toDateString() === new Date().toDateString();
	const when = at.toLocaleString(undefined, {
		...(today ? {} : ({ day: "numeric", month: "short" } as const)),
		...({ hour: "numeric", minute: "2-digit" } as const),
	});
	return (
		<>
			{found === 0 && pass.state === "done" && <h1>They found no fault. That is no proof that there is none.</h1>}
			<p className="soft">
				{pass.state === "failed"
					? "Could not be read"
					: pass.state === "stopped"
						? "Stopped"
						: `Read by ${names(pass)}`}
				, {when}. {cost >= 0.01 ? `${cost < 0.1 ? "Under $0.10" : `$${cost.toFixed(2)}`} at list price. ` : ""}
				{newer && "The code went on since."}
			</p>
			{pass.why && <p className="failed">{pass.why}</p>}
			{pass.alone && <p className="soft">{pass.alone}</p>}
		</>
	);
}

/** What one has to know of it before its title. */
function useWord() {
	const { of } = useFinds();
	const { followed } = useDesk();
	return (f: Finding): { says: string; state: string } => {
		const stands = of.get(f.id);
		const weight = WEIGHT[said(f).weight];
		if (stands === "refused") return { says: f.check!.why, state: "off" };
		if (stands === "fixed") return { says: f.again!.why, state: "fixed" };
		if (f.again && stands !== "done" && stands !== "dropped")
			return {
				says: `${f.again.state === "still" ? "Still there" : "Partly fixed"}. ${f.again.why}`,
				state: "still",
			};
		if (stands === "unchecked") return { says: `${weight}. Not checked yet`, state: "wait" };
		const at = followed[f.id];
		const moved = (stands === "open" || stands === "kept") && (at?.state === "edited" || at?.state === "gone");
		return { says: moved ? `${weight}. The code here changed since` : weight, state: f.weight };
	};
}

function Rows({ list }: { list: readonly Finding[] }) {
	const { go } = useDesk();
	const word = useWord();
	return (
		<ul className="finds-rows">
			{list.map((f) => {
				const { says, state } = word(f);
				return (
					<li key={f.id} data-state={state}>
						<button type="button" onClick={() => go({ finds: f.id })}>
							<b>
								<Words text={said(f).title} />
							</b>
							<span>
								<Words text={says} />
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}
/** A sentence with names of code in it. */
const Words = ({ text }: { text: string }) =>
	text
		.split(/`([^`]+)`/)
		// biome-ignore lint/suspicious/noArrayIndexKey: pieces of one sentence
		.map((piece, i) => (i % 2 ? <code key={i}>{piece}</code> : piece));

// ---- one of them

function One({ finding }: { finding: Finding }) {
	const { go, decide, index, finds, notes, setOpenNote, followed } = useDesk();
	const { of, order, open, live } = useFinds();
	const { busy, failed, work } = useWork();
	const stands = of.get(finding.id)!;
	const { title, how, fix, weight, places } = said(finding);
	const { check, again } = finding;
	const at = followed[finding.id];
	// Who else found it, by the check's word.
	const all = [finding, ...finds.findings.filter((f) => f.check?.same === finding.id)];
	const first = finds.passes.find((p) => p.id === finding.pass)?.first.name;
	const by = [...new Set(all.map((f) => f.by))].sort((a, b) => Number(b === first) - Number(a === first));
	const word = (does: "keep" | "drop" | "done" | "undo") =>
		work(async () => {
			// The next one is where it was before this one left the list.
			const left = open.filter((f) => f.id !== finding.id);
			const next = open[open.findIndex((f) => f.id === finding.id) + 1] ?? left[0];
			await decide({ ...finding, places: lead(finding, at) }, does);
			if (does === "keep" || does === "drop") go({ finds: next?.id ?? "list" });
		});
	const show = ({ path, line, side }: Place) => {
		const part = index.partOf.get(path);
		if (!part) return;
		const here = at && path === finding.places[0]!.path && line === finding.places[0]!.line ? at : undefined;
		go({
			...{ part, path, symbol: undefined, tab: "code", from: finding.id },
			at: { line: here?.line ?? line, side },
		});
	};
	const note = finding.note && notes.find((n) => n.id === finding.note);
	const position = order.findIndex((f) => f.id === finding.id);
	const meta = {
		unchecked: live ? "Not checked yet" : "Not checked",
		refused: check?.verdict === "not_this_change" ? "It was so before" : "Refused by the check",
	}[stands as string];
	return (
		<Page
			title="Finding"
			count={position >= 0 ? `${position + 1} of ${order.length}` : undefined}
			foot={
				<>
					{failed && <p className="failed">Not kept: {failed}</p>}
					{stands === "open" || stands === "unchecked" ? (
						<>
							<button type="button" className="line" disabled={busy} onClick={() => word("drop")}>
								Not a problem
							</button>
							<button
								type="button"
								className="main"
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
										Keep<span> as note</span>
									</>
								)}
							</button>
						</>
					) : stands === "fixed" ? (
						<>
							<button type="button" className="line" disabled={busy} onClick={() => word("drop")}>
								Not a problem
							</button>
							<button type="button" className="main" disabled={busy} onClick={() => word("done")}>
								Settle
							</button>
						</>
					) : stands === "refused" ? (
						<>
							<p>Not in your notes</p>
							<button type="button" className="line" disabled={busy} onClick={() => word("keep")}>
								Keep it all the same
							</button>
						</>
					) : (
						<>
							<p>
								{stands === "kept"
									? "Kept as a note"
									: stands === "done"
										? "Settled"
										: "Not a problem. It won’t come back"}
							</p>
							{stands === "kept" && note && (
								<button
									type="button"
									className="line"
									onClick={() => {
										const a = note.anchor;
										if (a.kind === "lines")
											go({
												part: index.partOf.get(a.path),
												path: a.path,
												symbol: undefined,
												tab: "code",
												from: finding.id,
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
					)}
				</>
			}
		>
			<article className="one">
				<div className="what">
					<p className="meta">
						<b data-weight={weight}>{WEIGHT[weight]}</b>
						<span>{by.length > 1 ? `Found by ${by.join(" and ")}` : by[0]}</span>
						<span data-wait={stands === "unchecked" || undefined}>{meta ?? "Checked"}</span>
					</p>
					<h2>
						<Words text={title} />
					</h2>
					{again && (
						<p className="again" data-state={again.state}>
							<b>
								{{ fixed: "Fixed in the new code", still: "Still there", partly: "Partly fixed" }[again.state]}
							</b>{" "}
							<Words text={again.why} />
						</p>
					)}
					{!again && (at?.state === "edited" || at?.state === "gone") && (
						<p className="again">
							<b>The code here changed since.</b> Whether that fixes it, no one has looked.
						</p>
					)}
				</div>
				<div className="where">
					{places.map((p) => (
						<Around
							key={`${p.path}:${p.side}:${p.line}`}
							place={p}
							show={index.partOf.has(p.path) ? () => show(p) : undefined}
						/>
					))}
				</div>
				<div className="how">
					<h3>How it happens</h3>
					<Prose text={how} />
					<h3>The fix</h3>
					<Prose text={fix} />
					{check && (
						<>
							<h3>
								{check.verdict === "holds"
									? "What the check says"
									: check.right
										? "Put right by the check"
										: "What the check says"}
							</h3>
							<Prose text={check.why} />
						</>
					)}
				</div>
			</article>
		</Page>
	);
}

/** Its places, the first where it is by now: a note is begun on the code of today. */
function lead(
	f: Finding,
	at: { path: string; line: number; side: "old" | "new"; content?: string } | undefined,
): Place[] {
	const [first, ...rest] = f.places;
	if (!first || !at?.content || at.content === first.content) return f.places;
	return [{ ...first, path: at.path, line: at.line, side: at.side, content: at.content }, ...rest];
}

function Around({ place, show }: { place: Place; show: (() => void) | undefined }) {
	const { path, side, line, around, changed } = place;
	const from = around?.from ?? line;
	return (
		<div className="around">
			<header>
				<span title={path}>{path.split("/").slice(-2).join("/")}</span>
				{side === "old" && <em>before</em>}
				{show && (
					<button type="button" className="redraw" onClick={show}>
						Open
					</button>
				)}
			</header>
			<pre>
				{(around?.lines ?? [place.quote]).map((text, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a line is where it is
					<div key={i} data-hit={from + i === line ? (changed ? side : "near") : undefined}>
						<u>{from + i}</u>
						{text.replace(/\t/g, "  ") || " "}
					</div>
				))}
			</pre>
		</div>
	);
}

// ---- what nobody read

function NotRead() {
	const { finds } = useDesk();
	const { rest, tests } = useFinds();
	const { passes } = finds;
	const all = (which: "shut" | "partly") => [...new Set(passes.flatMap((p) => p.left[which]))];
	const [shut, partly] = [all("shut"), all("partly")];
	const generated = Math.max(0, ...passes.map((p) => p.left.generated));
	const unseen = [...new Set(passes.flatMap((p) => p.unseen))];
	const groups = [
		["No room for them", rest],
		["Shown in part", partly],
		["Never sent: git ignores them, or they hold keys", shut],
		["Tests: named, not shown", tests],
	] as const;
	return (
		<Page title="What was not read">
			<p className="soft">
				What was shown to a reader is not all understood by it either. Nothing was run.
				{generated > 0 && ` Files a tool wrote were left out: ${num(generated)}.`}
			</p>
			{unseen.length > 0 && (
				<>
					<h3>The readers say they did not look at</h3>
					<ul className="finds-rows stated">
						{unseen.map((u) => (
							<li key={u}>
								<Words text={u} />
							</li>
						))}
					</ul>
				</>
			)}
			{groups.map(([title, paths]) =>
				paths.length ? (
					<div key={title}>
						<h3>{title}</h3>
						<ul className="finds-rows stated">
							{paths.slice(0, 300).map((p) => (
								<li key={p}>{p}</li>
							))}
							{paths.length > 300 && <li>and {num(paths.length - 300)} more</li>}
						</ul>
					</div>
				) : null,
			)}
		</Page>
	);
}
