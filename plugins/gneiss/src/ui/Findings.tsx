import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
	bySure,
	byWeight,
	type Claimed,
	type Finding,
	LIVE,
	type Model,
	type Offer,
	type Pass,
	type Place,
	QUIET,
	type Reached,
	type Reader,
	type Standing,
	said,
	scopeOf,
	shownTo,
	standingOf,
	type Wants,
} from "../model/findings.ts";
import { num, Prose } from "./bits.tsx";
import type { Asked } from "./host.ts";
import { ReachPage } from "./Reach.tsx";
import { useDesk } from "./state.tsx";

export const files = (n: number) => `${num(n)} ${n === 1 ? "file" : "files"}`;
export const lines = (n: number) => `${num(n)} ${n === 1 ? "line" : "lines"}`;
const plain = (error: Error) => error.message.replace(/^gneiss: /, "");
const WEIGHT = { serious: "Serious", ordinary: "Ordinary", small: "Small" };

/** What there is of it, sorted by where it stands. */
export function useFinds() {
	const { finds, notes, review, index } = useDesk();
	return useMemo(() => {
		const { passes, findings, reached } = finds;
		const there = new Set(notes.map((n) => n.id));
		const all: (Finding | Reached)[] = [...findings, ...reached];
		const of = new Map<string, Standing>(all.map((f) => [f.id, standingOf(f, (n) => there.has(n))]));
		const some = (...which: Standing[]) => findings.filter((f) => which.includes(of.get(f.id)!)).sort(byWeight);
		const last = passes.at(-1);
		const live = LIVE(last) ? last : undefined;
		const code = `${review.source.base} ${review.source.tree}`;
		const scope = scopeOf(review.source.scope);
		const ofScope = passes.filter((p) => p.state !== "failed" && p.scope === scope);
		const still = (paths: string[]) => [...new Set(paths)].filter((p) => index.file.has(p));
		/** For one kind of reader, by the files it had. */
		const line = (wants: "faults" | "effects") => {
			const had = (p: Pass) => shownTo(p, wants).files;
			const read = ofScope.filter((p) => had(p).length > 0);
			const seen = new Set(read.flatMap(had));
			return {
				/** So much of it as is open was read. */
				read: read.length > 0,
				/** Nobody who read it broke off. */
				through: read.every((p) => shownTo(p, wants).through),
				/** The last that looked for this. */
				last: passes.findLast((p) =>
					wants === "faults" ? p.wants !== "effects" : p.wants && p.wants !== "faults",
				),
				/** The code went on since it was read. */
				newer: live === undefined && read.length > 0 && read.at(-1)!.code !== code,
				/** What had no room, and has not been read since. */
				rest: still(read.flatMap((p) => p.left.full)).filter((p) => !seen.has(p)),
				tests: still(read.flatMap((p) => p.left.tests)),
				shown: still([...seen]),
			};
		};
		const open = some("open");
		const waiting = some("unchecked");
		const order = [...open, ...waiting, ...some("fixed", "kept", "done", "dropped", "refused")];
		const effects = reached.filter((e) => e.kind === "effect").filter((e) => of.get(e.id) !== "same");
		const stays = reached.filter((e) => e.kind === "same").filter((e) => of.get(e.id) !== "same");
		const faults = line("faults");
		const undecided = open.length + waiting.length;
		return {
			...{ of, some, last, live, open, waiting, order, effects, stays, faults },
			to: passes.length ? (last?.wants === "effects" && !faults.read ? "reach" : "list") : "ask",
			says: live
				? "Fresh eyes are reading"
				: undecided
					? `Fresh eyes: ${undecided} to decide`
					: faults.newer
						? "Fresh eyes: new code"
						: "Fresh eyes",
			reach: line("effects"),
			count: findings.filter((f) => of.get(f.id) !== "same").length,
			/** Those that stand, or may: what was refused or struck out is no effect, and one that ended is none any more. */
			standing: effects.filter((e) => ["open", "unchecked", "kept"].includes(of.get(e.id)!)).sort(bySure),
			unweighed: [...effects, ...stays].filter((e) => of.get(e.id) === "unchecked"),
		};
	}, [finds, notes, review, index]);
}

/** The way in to both, in words that say how far it is. */
export function FindsButton() {
	const { go, review } = useDesk();
	const { says, to } = useFinds();
	// All of the code is no change that anybody could have made a mistake in.
	if (review.source.kind === "whole") return null;
	return (
		<button type="button" className="redraw" onClick={() => go({ finds: to })}>
			{says}
		</button>
	);
}

/** One thing at a time, over all of the map. */
export function FindingsPage() {
	const { view, finds } = useDesk();
	const what = view.finds!;
	const one = finds.findings.find((f) => f.id === what);
	if (one) return <One key={one.id} finding={one} />;
	const [page, kind, wants] = what.split(" ");
	if (page === "ask")
		return <Ask key={what} kind={(kind || "first") as Asked["kind"]} wants={(wants || "both") as Wants} />;
	if (what === "left") return <NotRead />;
	return what === "list" ? <List /> : <ReachPage what={what} />;
}

/** The two lists, each a tap from the other. */
function Tabs({ on }: { on: "list" | "reach" }) {
	const { go, finds } = useDesk();
	const { count, standing } = useFinds();
	const tab = (to: "list" | "reach" | "ask", name: string, n: number) => (
		<button
			type="button"
			role="tab"
			aria-selected={on === (to === "ask" ? "list" : to)}
			onClick={() => go({ finds: to })}
		>
			{name}
			{n > 0 && <small>{num(n)}</small>}
		</button>
	);
	return (
		<div role="tablist" className="finds-tabs">
			{tab(finds.passes.length ? "list" : "ask", "Findings", count)}
			{tab("reach", "Blast radius", standing.length)}
		</div>
	);
}

export function Page({
	title,
	tabs,
	count,
	back = "list",
	foot,
	children,
}: {
	title: string;
	/** In place of the title: one of the two lists. */
	tabs?: "list" | "reach";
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
				{tabs ? <Tabs on={tabs} /> : <b>{title}</b>}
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
export function useWork() {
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
	first: "They only read: nothing of the code is run. What they say is checked by another one, and waits for your word.",
	new: "They look at only the new edits, and say what of the last time is still so.",
	rest: "These files had no room the last time.",
	check: "One that made none of these findings tries to refute each.",
};

/** Whom one chose and has not sent yet: Pi puts the page up anew when a phone is turned. */
const choices = new Map<string, Asked>();

function Ask({ kind, wants }: { kind: Asked["kind"]; wants: Wants }) {
	const { offer, readBy, go, finds, review } = useDesk();
	const chosen = `${review.place} ${kind} ${wants}`;
	const [asked, setAsked] = useState<Asked>(() => choices.get(chosen) ?? { kind, wants });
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
	const home = wants === "effects" ? "reach" : "list";
	const back = finds.passes.length ? home : null;
	const { plan, first, second } = told ?? {};
	const looks = asked.wants !== "effects";
	const follows = asked.wants !== "faults";
	/** One of the two, on or off; the last one stays on. */
	const toggle = (to: "faults" | "effects") => {
		const now = { faults: looks, effects: follows, [to]: !(to === "faults" ? looks : follows) };
		if (now.faults || now.effects)
			setAsked({ ...asked, wants: now.faults && now.effects ? "both" : now.faults ? "faults" : "effects" });
	};
	const nothing = plan && !plan.slices.length && kind !== "check" && kind !== "new";
	const who = second ? `${first!.name} and ${second.name}` : first?.name;
	return (
		<Page
			title="Fresh eyes"
			{...(back === null ? { tabs: "list" as const } : {})}
			back={back}
			foot={
				<button
					type="button"
					className="main"
					disabled={!told || nothing || start.busy}
					onClick={() =>
						start.work(async () => {
							await readBy(
								{
									...{ kind, wants: told!.wants, first: told!.first! },
									...(told!.second || !looks ? { second: told!.second } : { one: true }),
								},
								name,
							);
							choices.delete(chosen);
							go({ finds: asked.wants === "effects" ? "reach" : home });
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
			{wants === "both" && (
				<div className="finds-what">
					<label className="choice">
						<input type="checkbox" checked={looks} onChange={() => toggle("faults")} />
						<span>
							<b>Findings</b>
							<span>What goes wrong, how, and the fix. They find some faults, not all.</span>
						</span>
					</label>
					<label className="choice">
						<input type="checkbox" checked={follows} onChange={() => toggle("effects")} />
						<span>
							<b>Blast radius</b>
							<span>What the change reaches, and what people notice.</span>
						</span>
					</label>
				</div>
			)}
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
					{kind !== "check" && looks ? (
						<label className="who">
							<select
								aria-label="Second model"
								value={key(second)}
								onChange={(e) => {
									const to = pick(e.target.value);
									setAsked({
										...{ kind, wants: asked.wants, first: first! },
										...(to ? { second: to } : { one: true }),
									});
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
					{looks && follows && kind !== "check" && second && (
						<p className="soft">Both look for faults, and {first!.name} also follows the blast radius.</p>
					)}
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
								: "What is open from the last time"}
							, and what the readers open of the repository, to {who}.
						</p>
					)}
					<LeftOut plan={plan} />
					<h3>What it takes</h3>
					<p>
						About {told.minutes[0]} to {told.minutes[1]} minutes, and {dollars(told.dollars)} at list price. On a
						subscription it counts as use.{" "}
						{plan.slices.length > 1
							? "None this large was measured, so it can cost more."
							: "A change that reaches far can cost more."}
					</p>
				</>
			)}
		</Page>
	);
}
const dollars = ([from, to]: [number, number]) => {
	const say = (n: number) => `$${n < 1 ? n.toFixed(2) : n < 10 ? (Math.round(n * 10) / 10).toFixed(2) : Math.ceil(n)}`;
	return to < 0.1 ? "less than $0.10" : `${say(from)} to ${say(to)}`;
};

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
export function useNow(on: boolean): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (!on) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [on]);
	return Math.max(now, on ? 0 : Date.now());
}
export const clock = (ms: number) => {
	const s = Math.max(0, Math.round(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const names = (pass: Pass, roles: Reader["role"][] = ["find", "again"]) =>
	[...new Set(pass.readers.filter((r) => roles.includes(r.role)).map((r) => r.model.name))].join(" and ");

function List() {
	const { go, finds, index, stopReading } = useDesk();
	const { some, live, open, waiting, faults, count } = useFinds();
	const { newer, rest, read, shown, last, through } = faults;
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
	// What is new for both is read for both, at one price.
	const { reach } = useFinds();
	const nextWants = (next === "new" ? reach.newer : reach.rest.length > 0) ? "both" : "faults";
	return (
		<Page
			title="Findings"
			tabs="list"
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
							<button
								type="button"
								className={todo ? "line" : "main"}
								onClick={() => go({ finds: `ask ${next} ${nextWants}` })}
							>
								{next === "new" ? "Read what is new" : "Read the rest"}
							</button>
						)}
						{waiting.length > 0 && !open.length && (
							<button type="button" className="main" onClick={() => go({ finds: "ask check faults" })}>
								Check {waiting.length === 1 ? "it" : `these ${waiting.length}`}
							</button>
						)}
						{open.length > 0 && (
							<button type="button" className="main" onClick={() => go({ finds: open[0]!.id })}>
								Decide on {open.length}
							</button>
						)}
						{!next && !todo && (
							<button
								type="button"
								className={read ? "line" : "main"}
								onClick={() => go({ finds: read ? "ask" : "ask first faults" })}
							>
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
			{live ? <Progress pass={live} /> : last && <Told pass={last} newer={newer} cost={cost} />}
			{read ? (
				<p className="some">
					{count === 0 && !live && (
						<b>
							{through
								? "They found no fault, which is not all clear."
								: "No fault so far, but not all of it was read."}{" "}
						</b>
					)}
					They were shown {files(shown.length)} of {num(index.file.size)}, and find some faults, not all: in trials
					about half of those that were known.
				</p>
			) : (
				!live && (
					<>
						<h1>Nobody looked for faults here yet</h1>
						<p className="soft">
							Agents that did not write the change can, and another one checks what they find.
						</p>
					</>
				)
			)}
			{groups.map(([title, list]) =>
				list.length ? (
					<div key={title}>
						<h3>{title}</h3>
						<Rows list={list} />
					</div>
				) : null,
			)}
			{last && !live && read && (
				<ul className="finds-rows apart">
					<li>
						<button type="button" onClick={() => go({ finds: "left" })}>
							<b>What was not read</b>
							<span>{notRead(finds.passes, rest, faults.tests)}</span>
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

const DOES = {
	find: "looks for faults",
	again: "looks what is fixed, and for new faults",
	check: "checks what was found",
	reach: "follows what it reaches",
	weigh: "checks the effects",
};
export function Progress({ pass }: { pass: Pass }) {
	const STATE = { waiting: "waits", reading: "", done: "done", stopped: "stopped", failed: "could not go on" };
	return (
		<ul className="readers" aria-live="polite">
			{pass.readers.map((r) => (
				<li key={r.id} data-state={r.state}>
					<i />
					<b>{r.model.name}</b>
					<span>
						{DOES[r.role]}
						{r.state === "reading"
							? r.doing
								? `: ${r.doing}`
								: ""
							: `, ${STATE[r.state]}${r.why ? `: ${r.why}` : ""}`}
					</span>
				</li>
			))}
			{pass.alone && <li className="soft">{pass.alone}</li>}
		</ul>
	);
}

export function Told({
	pass,
	newer,
	cost,
	roles,
}: {
	pass: Pass;
	newer: boolean;
	cost: number;
	roles?: Reader["role"][];
}) {
	const at = new Date(pass.ended ?? pass.at);
	const today = at.toDateString() === new Date().toDateString();
	const when = at.toLocaleString(undefined, {
		...(today ? {} : ({ day: "numeric", month: "short" } as const)),
		...({ hour: "numeric", minute: "2-digit" } as const),
	});
	return (
		<>
			<p className="soft">
				{pass.state === "failed"
					? "Could not be read"
					: pass.state === "stopped"
						? "Stopped"
						: names(pass, roles)
							? `Read by ${names(pass, roles)}`
							: "Checked"}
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
export const Words = ({ text }: { text: string }) =>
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
export function lead(
	f: Claimed,
	at: { path: string; line: number; side: "old" | "new"; content?: string } | undefined,
): Place[] {
	const [first, ...rest] = f.places;
	if (!first || !at?.content || at.content === first.content) return f.places;
	return [{ ...first, path: at.path, line: at.line, side: at.side, content: at.content }, ...rest];
}

export function Around({ place, show, tag }: { place: Place; show: (() => void) | undefined; tag?: string }) {
	const { path, side, line, around, changed } = place;
	const from = around?.from ?? line;
	return (
		<div className="around">
			<header>
				<span title={path}>{path.split("/").slice(-2).join("/")}</span>
				{tag ? <em>{tag}</em> : side === "old" && <em>before</em>}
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
	const { rest, tests } = useFinds().faults;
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
