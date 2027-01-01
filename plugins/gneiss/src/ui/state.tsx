import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { checkAtlas, type Drawn } from "../engine/atlas-model.ts";
import type { Followed } from "../engine/follow.ts";
import { isDocument } from "../model/blocks.ts";
import type { Film } from "../model/film.ts";
import {
	bySure,
	byWeight,
	effectText,
	type Finding,
	type Findings,
	LIVE,
	noteText,
	type Offer,
	type Pass,
	type Reached,
	standingOf,
	said as told,
	type Uses,
} from "../model/findings.ts";
import type { Loop } from "../model/loop.ts";
import { type Anchor, applyMark, type MarkOp, type Note, stateOf } from "../model/marks.ts";
import { CLEARED, cleared, judge, type ReadState, type Since } from "../model/seen.ts";
import type { StandingTour } from "../model/tour.ts";
import type { Atlas, Facts, FileChange, Part, Review, Sym } from "../model/types.ts";
import { nextOn, type Stop, wayOf } from "../model/way.ts";
import { type Asked, type Drawing, type Left, type Opened, useHost, type Way } from "./host.ts";
import { type, typed, typedName } from "./words.ts";

export interface View {
	part?: string;
	symbol?: string;
	path?: string;
	/** Counts up so that going to the same place twice scrolls there twice. */
	jump: number;
	/** `since`: the code again, as no more than what is new since it was read. */
	/** `doc`: its documents, as one reads them. */
	tab: "contracts" | "code" | "since" | "doc";
	flow?: string;
	step: number;
	sequence: boolean;
	layer?: string;
	/** The list of what to read first, over all of it. */
	first?: boolean;
	/** One thing of it, by its id: of the part that is open, or of several, no more than its files. */
	stop?: string;
	/** What the newest round says and changed, in place of a part. */
	round?: boolean;
	/** What fresh eyes found, over all of it: `list`, `ask` before they read, `left` what nobody read, or one finding's id. */
	finds?: string;
	/** The finding one came from to see its code, and where that is. */
	from?: string;
	at?: { line: number; side: "old" | "new" };
	/** The page of the tour: 0 its opening, then a page per chapter, then what is left. */
	tour?: number;
	/** The last one been to, to go on from. */
	reached?: number;
}

/** The facts, indexed once. */
export interface Index {
	file: Map<string, FileChange>;
	symbol: Map<string, Sym>;
	symbolsOf: Map<string, Sym[]>;
	part: Map<string, Part>;
	partOf: Map<string, string>;
	callers: Map<string, string[]>;
	weight: Map<string, { add: number; del: number; noise: number }>;
}

function indexOf(facts: Facts, atlas: Atlas): Index {
	const file = new Map(facts.files.map((f) => [f.path, f]));
	const callers = new Map<string, string[]>();
	for (const e of facts.edges)
		if (e.change !== "removed") (callers.get(e.to) ?? callers.set(e.to, []).get(e.to)!).push(e.from);
	const weight = new Map(
		atlas.parts.map((p) => {
			const sum = { add: 0, del: 0, noise: 0 };
			for (const path of p.files) {
				const f = file.get(path)!;
				if (f.noise) sum.noise++;
				else {
					sum.add += f.add;
					sum.del += f.del;
				}
			}
			return [p.id, sum];
		}),
	);
	return {
		file,
		symbol: new Map(facts.symbols.map((s) => [s.id, s])),
		symbolsOf: Map.groupBy(facts.symbols, (s) => s.path),
		part: new Map(atlas.parts.map((p) => [p.id, p])),
		partOf: new Map(atlas.parts.flatMap((p) => p.files.map((f) => [f, p.id] as const))),
		callers,
		weight,
	};
}

/** The part a note is at now: a map drawn again has other parts, but the code is where it was. */
export function homeOf(anchor: Anchor, index: Index): string | undefined {
	if (anchor.kind === "lines") return index.partOf.get(anchor.path);
	if (anchor.kind === "symbol") return index.partOf.get(anchor.symbol.split("#")[0]!);
	if (index.part.has(anchor.part) || anchor.kind !== "part")
		return index.part.has(anchor.part) ? anchor.part : undefined;
	// The part that has most of its files by now.
	const count = new Map<string, number>();
	for (const file of anchor.files ?? []) {
		const part = index.partOf.get(file);
		if (part) count.set(part, (count.get(part) ?? 0) + 1);
	}
	return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

interface Desk {
	review: Review;
	atlas: Atlas;
	index: Index;
	/** The model's map: none asked for yet, on its way, there, or why not. */
	drawing: { state: "none" | Drawing["state"]; why?: string };
	/** The map is of an earlier state of the change. */
	older: boolean;
	draw(): void;
	/** The explainer: `writing` while someone is at it. */
	film: Film | null;
	filmState: "none" | "writing" | "there" | { failed: string };
	askFilm(): void;
	tour: StandingTour | null;
	tourState: "none" | "writing" | "there" | { failed: string };
	askTour(): void;
	/** How many files differ in newer code that is there. What is on screen holds still until `show`. */
	newer: number | undefined;
	show(): Promise<void>;
	view: View;
	go(to: Partial<View>): void;
	/** To a step of the flow being walked. With the code open, the code comes along. */
	walk(step: number): void;
	/** To a symbol or a file, wherever it is. */
	open(symbol: string): void;
	/** Read as they are now. */
	read: Set<string>;
	states: Map<string, ReadState>;
	/** What is new in files that changed since they were read. */
	since: Map<string, Since>;
	markRead(paths: string[], read: boolean): void;
	/** What to read, in order: the one answer to what comes next, whoever asks. */
	way: Stop[];
	/** The next of them not read, after the one that is open. */
	next: Stop | undefined;
	goTo(stop: Stop): void;
	/** What is open to read: a part, or a stop on the way. */
	here: { name: string; files: string[]; stop?: Stop } | undefined;
	/** Those said, and the one being started; those on lines where their lines are by now. */
	notes: Note[];
	/** What became of a note's lines, for those whose code went on. */
	followed: Record<string, Followed>;
	/** What fresh eyes found, and who read what. */
	finds: Findings;
	/** What having it read would take. */
	offer(asked: Asked): Promise<Offer>;
	/** Who uses what changed, on lines the change did not touch: looked for when it is first asked. */
	uses: Uses | { failed: string } | undefined;
	lookForUses(): void;
	readBy(asked: Asked, pass: string): Promise<void>;
	stopReading(pass: Pass): Promise<void>;
	/** A word on a finding. What is kept is a note of this round from then on. */
	decide(finding: Finding | Reached, does: "keep" | "drop" | "done" | "undo"): Promise<void>;
	loop: Loop | undefined;
	to: Left["to"];
	/** Whether anything in this session is at work. */
	working: boolean;
	/** Notes written for the next round. */
	drafts: Note[];
	finish(round: { key: string; verdict: "changes" | "approved"; word: string; here: boolean }): Promise<void>;
	/** Looks again at what is left. */
	again(back: boolean): Promise<void>;
	nudge(): Promise<void>;
	/** Shows the newest code with what the agent says of it. */
	showRound(): Promise<void>;
	/** Starts a note, or opens the one that is there. */
	annotate(anchor: Anchor, question?: string): void;
	/** Whether the open part shows its documents: asked for, or there is nothing else in it. */
	inDoc: boolean;
	openNote: string | undefined;
	setOpenNote(id: string | undefined): void;
	/** The size asked for the open note; until then it is as suits the screen. */
	large: boolean | undefined;
	setLarge(large: boolean): void;
	/** What one says at the end, chosen and not sent. */
	verdict: "changes" | "approved" | undefined;
	setVerdict(verdict: "changes" | "approved"): void;
	/** Whether the list of notes is open. */
	tray: boolean;
	setTray(tray: boolean): void;
	/** Whether the end of the round is open. */
	finishing: boolean;
	setFinishing(finishing: boolean): void;
	/** Writes in a note, for the next round. */
	write(id: string, text: string): void;
	/** What could not be kept, and the note whose words are still there. */
	trouble: { says: string; note?: Note } | undefined;
	forget(): void;
	/** Sends what is written in a note now, or `text`, as a question. Fails when it did not arrive. */
	ask(id: string, text?: string): Promise<void>;
	change(op: MarkOp): void;
	/** What is typed into a note and not added goes by this name, whatever becomes of its lines. */
	nameOf(id: string): string;
}

/** Whether what is open is one of them, by its name: a pass, a reader, a step and a number. */
export const isClaim = (name: string) => /^[0-9a-f]{8}\./.test(name);
const textOf = (f: Finding | Reached) => (!("kind" in f) ? noteText(f) : f.kind === "effect" ? effectText(f) : f.title);

const contentOf = (file: FileChange | undefined, side: "old" | "new") => {
	const content = side === "old" ? file?.old : file?.now;
	return content === undefined ? {} : { content };
};

const DeskContext = createContext<Desk | null>(null);
export const useDesk = () => useContext(DeskContext)!;

/** How many files are not what they were, those that came and went included. */
function differing(was: Facts, now: Facts): number {
	const before = new Map(was.files.map((f) => [f.path, `${f.old} ${f.now} ${f.hash}`]));
	const changed = now.files.filter((f) => before.get(f.path) !== `${f.old} ${f.now} ${f.hash}`).length;
	const after = new Set(now.files.map((f) => f.path));
	return changed + was.files.filter((f) => !after.has(f.path)).length;
}

/**
 * What a page held as it went. Pi takes a pane down and puts it up again when a phone is turned: one that comes back
 * within a moment goes on where it was. Opened anew later, it starts anew.
 */
interface Held {
	loaded: Opened;
	view: View;
	openNote: string | undefined;
	large: boolean | undefined;
	draft: Note | undefined;
	finishing: boolean;
	tray: boolean;
	verdict: Desk["verdict"];
	/** When it went; of one still there, never. */
	left: number;
}
const held = new Map<string, Held>();
const MOMENT = 3_000;

export function DeskProvider({ children }: { children: ReactNode }) {
	const host = useHost();
	const [again] = useState(() => {
		const was = held.get(host.id);
		return was && Date.now() - was.left < MOMENT ? was : undefined;
	});
	const [loaded, setLoaded] = useState<Opened | string | null>(again?.loaded ?? null);
	const [newer, setNewer] = useState<number>();
	const up = useRef(false);
	up.current = loaded !== null && typeof loaded !== "string";
	const refresh = useCallback(
		() =>
			host.review().then(
				(now) => {
					setNewer(undefined);
					setLoaded(now);
				},
				(error: Error) => {
					// What is there stays, with what is half written on it.
					if (up.current) throw error;
					setLoaded(error.message);
				},
			),
		[host.review],
	);
	// biome-ignore lint: the first time is not when it comes back
	useEffect(() => {
		if (!again) void refresh();
	}, [refresh]);
	const shown = loaded && typeof loaded !== "string" ? loaded : undefined;
	useEffect(() => {
		if (!shown) return;
		let over = false;
		const stop = host.watchCode(shown.review, async () => {
			const found = await host.review().catch(() => undefined);
			if (over || !found) return;
			const { review } = found;
			// Put back as it was, there is nothing to say.
			const same = review.id === shown.review.id;
			setNewer(same ? undefined : Math.max(1, differing(shown.review.facts, review.facts)));
		});
		return () => {
			over = true;
			stop();
		};
	}, [host.watchCode, host.review, shown]);
	if (loaded === null) return <div className="wait">Reading the change…</div>;
	if (typeof loaded === "string")
		return (
			<div className="wait">
				<p>{loaded}</p>
				<button type="button" className="main" onClick={refresh}>
					Try again
				</button>
			</div>
		);
	if (loaded.review.facts.files.length === 0)
		return (
			<div className="wait">
				<div>
					<p>
						{loaded.review.source.scope.kind === "uncommitted"
							? "There is no uncommitted work."
							: `Nothing changed in ${loaded.review.source.label}.`}
					</p>
					<Missing of={loaded.review.source.missing} />
					<div className="choices">
						{loaded.review.source.scope.kind !== "all" && loaded.review.source.scopes && (
							<button type="button" className="main" onClick={() => host.goTo(loaded.review.source.scopes!.all)}>
								Show everything
							</button>
						)}
						<button type="button" className="quiet" onClick={() => void refresh().catch(() => {})}>
							Look again
						</button>
					</div>
				</div>
			</div>
		);
	return (
		<Desk
			key={`${loaded.review.place} ${JSON.stringify(loaded.review.source.scope)}`}
			{...loaded}
			again={loaded === again?.loaded ? again : undefined}
			newer={newer}
			// Read anew: what was ticked since the code was looked at counts.
			show={refresh}
		>
			{children}
		</Desk>
	);
}

/** What is not in the change, because it could not be: nothing is left out without a word. */
export function Missing({ of }: { of: Review["source"]["missing"] }) {
	if (!of?.length) return null;
	const say = (why: string, words: string) => {
		const some = of.filter((m) => m.why === why).map((m) => m.path);
		if (!some.length) return null;
		const more = some.length > 2 ? `, and ${some.length - 2} more` : "";
		return (
			<p className="missing" title={some.join("\n")}>
				Left out, {words}: {some.slice(0, 2).join(", ")}
				{more}
			</p>
		);
	};
	return (
		<>
			{say("unreadable", "can’t be read")}
			{say("large", "over 10 MB")}
		</>
	);
}

function Desk({
	review,
	notes: storedNotes,
	reading: storedReading,
	steps: storedSteps,
	since: storedSince,
	drawn,
	film: storedFilm,
	tour: storedTour,
	care,
	newer,
	show,
	again,
	followed: storedFollowed,
	loop: storedLoop,
	to: storedTo,
	children,
}: Opened & { again: Held | undefined; newer: number | undefined; show(): Promise<void>; children: ReactNode }) {
	const host = useHost();
	const [atlas, setAtlas] = useState(review.atlas);
	const [drawing, setDrawing] = useState<Desk["drawing"]>({ state: drawn ? "done" : "none" });
	const [older, setOlder] = useState(review.older === true);
	const [view, setView] = useState<View>(again?.view ?? { jump: 0, tab: "contracts", step: 0, sequence: false });
	const [kept, setKept] = useState(storedNotes);
	const [finds, setFinds] = useState(storedReading);
	const [loop, setLoop] = useState(storedLoop);
	const [to, setTo] = useState(storedTo);
	const [followed, setFollowed] = useState(storedFollowed);
	const [steps, setSteps] = useState(storedSteps);
	const [film, setFilm] = useState(storedFilm);
	const [filmState, setFilmState] = useState<Desk["filmState"]>(storedFilm ? "there" : "none");
	const [tour, setTour] = useState(storedTour);
	const [tourState, setTourState] = useState<Desk["tourState"]>(storedTour ? "there" : "none");
	const [draft, setDraft] = useState(again?.draft);
	const [openNote, setOpenNote] = useState(again?.openNote);
	const [large, setLarge] = useState(again?.large);
	const [trouble, setTrouble] = useState<Desk["trouble"]>();
	const [finishing, setFinishing] = useState(again?.finishing ?? false);
	const [tray, setTray] = useState(again?.tray ?? false);
	const [verdict, setVerdict] = useState(again?.verdict);
	// Written down at each change, as the next one may be up before this one is down.
	const own = useRef<Held>(undefined);
	useLayoutEffect(() => {
		const loaded = {
			review,
			notes: kept,
			reading: finds,
			loop,
			to,
			followed,
			steps,
			since: storedSince,
			drawn,
			film,
			tour,
			care,
		};
		const asked = { openNote, large, draft, finishing, tray, verdict };
		own.current = { loaded, view, ...asked, left: Number.POSITIVE_INFINITY };
		held.set(host.id, own.current);
	});
	useEffect(
		() => () => {
			if (held.get(host.id) === own.current) own.current!.left = Date.now();
		},
		[host.id],
	);

	useEffect(() => {
		setAtlas(review.atlas);
		setOlder(review.older === true);
	}, [review]);
	const taken = useCallback((left: Left) => {
		setKept(left.notes);
		setFinds(left.reading);
		setLoop(left.loop);
		setTo(left.to);
	}, []);
	// Answers cross: only the last one asked for counts, and none asked for before something was written here.
	const turn = useRef(0);
	const look = useCallback(async () => {
		const mine = ++turn.current;
		const left = await host.left(review.place);
		if (mine === turn.current) taken(left);
	}, [host.left, review.place, taken]);
	// Code takes a while to read, so what is left on it may have moved on since: asked again, not taken from there.
	useEffect(() => {
		setFollowed(storedFollowed);
		look().catch(() => {});
	}, [storedFollowed, look]);
	const [working, setWorking] = useState(false);
	useEffect(() => host.watchWork(setWorking), [host.watchWork]);
	useEffect(() => setSteps(storedSteps), [storedSteps]);
	// Newer code may have moved away from a tour that stood, or from an explainer.
	useEffect(() => {
		setTour(storedTour);
		setFilm(storedFilm);
	}, [storedTour, storedFilm]);
	useEffect(
		() =>
			host.watchFilm(review.id, review.place, (made) => {
				setFilm(made);
				setFilmState("there");
			}),
		[host.watchFilm, review.id, review.place],
	);
	useEffect(
		() =>
			host.watchTour(review.id, review.place, (written) => {
				setTour(written);
				setTourState("there");
			}),
		[host.watchTour, review.id, review.place],
	);
	const askTour = useCallback(() => {
		setTourState("writing");
		host.askTour(review.id, review.place).catch((error: Error) => setTourState({ failed: error.message }));
	}, [host.askTour, review.id, review.place]);
	useEffect(
		() => host.watchLeft(review.place, () => void look().catch(() => {})),
		[host.watchLeft, review.place, look],
	);

	const draw = useCallback(() => {
		setOlder(false);
		setDrawing({ state: "drawing" });
		host.draw(review.id).catch((error: Error) => setDrawing({ state: "failed", why: error.message }));
	}, [host.draw, review.id]);
	// biome-ignore lint: once, for a change that has none
	useEffect(() => {
		if (!drawn && host.drawsAlone) draw();
		if (!storedTour && host.drawsAlone) askTour();
	}, []);
	useEffect(
		() =>
			host.watchDrawing(review.id, ({ state, why, drawn: written }) => {
				setDrawing({ state, why });
				const half = written as Drawn | undefined;
				const parts = half?.parts?.filter((p) => p.files && p.summary) ?? [];
				if (!half || !parts.length) return;
				// Half a map: what is there so far, and no word yet about files still to be placed.
				const atlas = checkAtlas(
					{ ...half, parts, links: half.links ?? [], flows: (half.flows ?? []).filter((f) => f.steps) },
					review.facts,
				);
				if (state !== "done") atlas.parts = atlas.parts.filter((p) => p.id !== "unplaced");
				setAtlas(atlas);
			}),
		[host.watchDrawing, review],
	);

	const index = useMemo(() => indexOf(review.facts, atlas), [review, atlas]);
	const { states, since } = useMemo(() => {
		const judged = judge(review.facts.files, steps, review.place);
		const since = new Map<string, Since>();
		// Git's word is for the steps as they were when it was asked: one made since is the whole way, and needs none.
		for (const [path, told] of Object.entries(storedSince)) {
			const names = [path, index.file.get(path)?.oldPath, told.as];
			if (
				judged.states.get(path) === "read" ||
				!steps.some((s) => s.place === review.place && s.to !== CLEARED && names.includes(s.path))
			)
				continue;
			judged.states.set(path, told.state);
			if (told.state === "changed") since.set(path, told);
		}
		return { states: judged.states, since };
	}, [review, index, steps, storedSince]);
	const read = useMemo(() => new Set([...states].filter(([, s]) => s === "read").map(([p]) => p)), [states]);
	const markRead = useCallback(
		(paths: string[], on: boolean) => {
			const files = paths.flatMap((p) => review.facts.files.find((f) => f.path === p) ?? []);
			const add: Way[] = on
				? files.flatMap((f) => (f.old && f.now ? [{ path: f.path, from: f.old, to: f.now }] : []))
				: [];
			const names = files.flatMap((f) => [f.path, f.oldPath, storedSince[f.path]?.as]);
			const clear = on ? [] : [...new Set(names.filter((n) => n !== undefined))];
			const { place } = review;
			// After all there is, also where the clock of who kept those is ahead of this one.
			const at = steps.reduce((last, s) => Math.max(last, s.at + 1), Date.now());
			const same = (a: Way, b: Way) => a.path === b.path && a.from === b.from && a.to === b.to;
			setSteps((now) => [
				...cleared(now, clear, place, at).filter((s) => !add.some((a) => same(a, s) && s.place === place)),
				...add.map((a) => ({ ...a, place, at })),
			]);
			// One that was not kept must not look read.
			host.read(review, add, clear).catch(() => setSteps(steps));
		},
		[host.read, review, steps, storedSince],
	);
	const mark = useCallback(
		async (op: MarkOp) => {
			turn.current++;
			let was: Note | undefined;
			setKept((now) => {
				was = now.find((n) => n.id === op.note);
				return applyMark(now, op);
			});
			try {
				await host.mark(review.place, op);
			} catch (error) {
				// Not as if it were kept: as it was before.
				const before = was;
				setKept((now) => [...now.filter((n) => n.id !== op.note), ...(before ? [before] : [])]);
				throw error;
			} finally {
				void look().catch(() => {});
			}
		},
		[host.mark, review.place, look],
	);

	const go = useCallback(
		(asked: Partial<View>) => {
			// What is new in a part comes first, where something is.
			const news =
				asked.part &&
				asked.tab === "contracts" &&
				index.part.get(asked.part)?.files.some((f) => states.get(f) === "changed");
			const to = news ? { ...asked, tab: "since" as const } : asked;
			setView((v) => ({
				...v,
				...(to.part ? { round: false, finds: undefined, first: false, stop: undefined } : {}),
				...(to.round ? { first: false, finds: undefined, stop: undefined } : {}),
				at: undefined,
				// From a finding to its code, and back.
				from: to.part && v.finds && (isClaim(v.finds) || v.finds.startsWith("uses ")) ? v.finds : undefined,
				...to,
				...(to.tour === undefined ? {} : { reached: to.tour }),
				jump: v.jump + 1,
			}));
		},
		[index, states],
	);
	const [uses, setUses] = useState<Desk["uses"]>();
	const asked = useRef("");
	const lookForUses = useCallback(() => {
		if (asked.current === review.id) return;
		asked.current = review.id;
		setUses(undefined);
		host.uses(review.id).then(
			(now) => {
				if (asked.current === review.id) setUses(now);
				// A clone that had not all files yet may have them the next time.
				if (now.lacking) asked.current = "";
			},
			(error: Error) => {
				asked.current = "";
				setUses({ failed: error.message.replace(/^gneiss: /, "") });
			},
		);
	}, [host.uses, review.id]);
	// Readers of another session tell this page nothing, and a link may miss a word: looked at while they are at it.
	const live = finds.passes.some(LIVE);
	useEffect(() => {
		if (!live) return;
		const timer = setInterval(() => !document.hidden && void look().catch(() => {}), 5_000);
		return () => clearInterval(timer);
	}, [live, look]);
	// Newer code was asked for: in the part that is open, what is new of it comes up.
	const seen = useRef(review.id);
	// biome-ignore lint: when the review is another
	useEffect(() => {
		if (seen.current !== review.id && view.part)
			go({ part: view.part, tab: "contracts", symbol: undefined, path: undefined });
		seen.current = review.id;
	}, [review.id]);
	const open = useCallback(
		(id: string) => {
			const path = id.split("#")[0]!;
			go({
				part: index.partOf.get(path)!,
				path,
				symbol: index.symbol.has(id) ? id : undefined,
				tab: isDocument(path) ? "doc" : "code",
				layer: undefined,
			});
		},
		[go, index],
	);
	const back = useRef(again !== undefined);
	// biome-ignore lint: goes when the host says so
	useEffect(() => {
		const at = host.place?.at;
		if (at === undefined || back.current) {
			back.current = false;
			return;
		}
		if (index.part.has(at)) go({ part: at, path: undefined, symbol: undefined, tab: "contracts" });
		else if (index.partOf.has(at.split("#")[0]!)) open(at);
	}, [host.place]);
	const at = view.symbol ?? view.path ?? view.part;
	// biome-ignore lint: told when the place changes
	useEffect(() => host.onPlace(at), [at]);

	// A note goes with the part it was opened on.
	const reading = view.part !== undefined || view.round === true;
	useEffect(() => {
		if (!reading) setOpenNote(undefined);
	}, [reading]);

	const notes = useMemo(
		() =>
			(draft ? [...kept, draft] : kept).map((note) => {
				const at = followed[note.id];
				if (!at || note.anchor.kind !== "lines") return note;
				const { path, side, line, endLine } = at;
				// Kept as it was written: followed from there each time, an edit taken back brings it back.
				return { ...note, anchor: { ...note.anchor, path, side, line, endLine } };
			}),
		[kept, draft, followed],
	);
	/** As it is kept, not where it is by now. */
	const noteOf = (id: string) => [...kept, ...(draft ? [draft] : [])].find((n) => n.id === id)!;
	const write = (note: Note, text: string) => {
		if (draft?.id === note.id) setDraft(undefined);
		if (note.anchor.kind === "lines" && note.anchor.content) host.holdContent(review.id, note.anchor.content);
		return mark({ do: "write", note: note.id, anchor: note.anchor, text });
	};
	/** What was typed stays on this device until Pi has it. */
	const done = (note: Note, text: string) => {
		const name = typedName(review.place, note.anchor);
		if (typed(name).trim() === text) type(name, "");
	};
	const ask = async (note: Note, text?: string) => {
		if (text !== undefined)
			try {
				await write(note, text);
				done(note, text);
			} catch (error) {
				if (!note.messages.length) setDraft(note);
				throw error;
			}
		try {
			await host.ask(review.id, review.place, note.id);
		} finally {
			// Sent or not, as Pi has it.
			await look().catch(() => {});
		}
	};
	const way = useMemo(() => {
		const there = new Set(kept.map((n) => n.id));
		const stands = (f: Finding | Reached) => standingOf(f, (n) => there.has(n));
		const at = (f: Finding | Reached) => followed[f.id]?.path ?? f.places[0]!.path;
		const faults = finds.findings.filter((f) => stands(f) === "kept").sort(byWeight);
		const effects = finds.reached
			.filter((e) => e.kind === "effect")
			.filter((e) => ["open", "kept"].includes(stands(e)))
			.sort(bySure);
		return wayOf({
			...{ files: review.facts.files, states, parts: atlas.parts, care },
			tour: tour?.chapters.map(({ title, code }) => ({ title, files: [...new Set(code.map((c) => c.file))] })),
			said: [
				...faults.map((f) => ({ path: at(f), says: `You kept: ${told(f).title}` })),
				...effects.map((e) => ({ path: at(e), says: `Effect: ${told(e).title}` })),
			],
		});
	}, [review, states, atlas, care, tour, finds, kept, followed]);
	const stop = view.part === undefined ? undefined : way.find((s) => s.id === view.stop);
	const part = view.part === undefined ? undefined : index.part.get(view.part);
	const here: Desk["here"] = stop
		? { name: stop.name, files: stop.files, stop }
		: part && { name: part.name, files: part.files };
	const next = nextOn(
		way,
		states,
		here ? { id: stop?.id, files: here.files } : view.round ? way.find((s) => s.kind === "news") : undefined,
	);
	const goTo = (to: Stop) => {
		const rest = { path: undefined, symbol: undefined, flow: undefined, layer: undefined, tour: undefined };
		if (to.kind === "news") return go({ ...rest, round: true, part: undefined });
		go({ ...rest, part: index.partOf.get(to.files[0]!)!, stop: to.id, tab: "code" });
	};
	const inside = here?.files ?? [];
	const real = inside.filter((f) => !index.file.get(f)?.noise);
	const inDoc =
		inside.some(isDocument) &&
		(view.tab === "doc" || (view.tab !== "code" && real.length > 0 && real.every(isDocument)));
	const drafts = kept.filter((n) => stateOf(n) === "draft" && !n.going);
	const settle = async (work: Promise<unknown>) => {
		try {
			await work;
		} finally {
			await look().catch(() => {});
		}
	};

	const desk: Desk = {
		review,
		atlas,
		index,
		drawing,
		older,
		draw,
		film,
		filmState,
		askFilm() {
			setFilmState("writing");
			host.askFilm(review.id, review.place).catch((error: Error) => setFilmState({ failed: error.message }));
		},
		tour,
		tourState,
		askTour,
		newer,
		show,
		view,
		go,
		open,
		walk(to) {
			const steps = atlas.flows.find((f) => f.id === view.flow)!.steps;
			const step = Math.max(0, Math.min(steps.length - 1, to));
			go({ step });
			const { symbol, part } = steps[step]!;
			if (view.part) symbol ? open(symbol) : go({ part, symbol: undefined, path: undefined });
		},
		read,
		states,
		since,
		markRead,
		...{ way, next, goTo, here },
		notes,
		followed,
		loop,
		to,
		working,
		drafts,
		finish: ({ key, ...round }) =>
			settle(
				host.finish({
					...{ review, key, expect: loop?.round ?? 0, notes: drafts.map((n) => n.id), newer: newer !== undefined },
					// A pull request no agent here asked about is a colleague's.
					foreign: review.source.kind === "pr" && loop?.asked !== true,
					...round,
				}),
			),
		finds,
		uses,
		lookForUses,
		offer: (asked) => host.offer(review.id, asked),
		readBy: (asked, pass) => settle(host.readBy(review.id, asked, pass)),
		stopReading: (pass) => settle(host.stopReading(review.place, pass)),
		decide(finding, does) {
			const [lead] = finding.places;
			const note: Note | undefined =
				does === "keep" && lead
					? {
							id: crypto.randomUUID(),
							anchor: {
								...{ kind: "lines", part: index.partOf.get(lead.path) ?? "", path: lead.path, side: lead.side },
								...{ line: lead.line, endLine: lead.line, quote: `${lead.quote}\n` },
								...(lead.content ? { content: lead.content } : {}),
							},
							messages: [{ by: "me", text: textOf(finding), unsent: true }],
						}
					: undefined;
			turn.current++;
			return settle(host.decide(review.place, finding.id, does, note));
		},
		again: (back) => settle(host.again(review.place, loop!.last!.key, back)),
		nudge: () => settle(host.nudge(review.place, loop?.nudged ?? 0)),
		async showRound() {
			const at = loop?.ready?.at;
			await show();
			go({ round: true, part: undefined, symbol: undefined, path: undefined, tour: undefined, flow: undefined });
			if (at !== undefined) host.looked(review.place, at);
		},
		annotate(given, question) {
			const file = given.kind === "lines" ? index.file.get(given.path) : undefined;
			const anchor: Anchor =
				given.kind === "lines"
					? { ...given, ...(given.content ? {} : contentOf(file, given.side)) }
					: given.kind === "part"
						? { ...given, files: index.part.get(given.part)?.files.slice(0, 50) ?? [] }
						: given;
			const name = typedName(review.place, anchor);
			const there = notes.find((n) => typedName(review.place, n.anchor) === name && stateOf(n) !== "settled");
			const note = there ?? { id: crypto.randomUUID(), anchor, messages: [] };
			setOpenNote(note.id);
			setLarge(undefined);
			if (question && !note.messages.length) void ask(note, question).catch(() => {});
			else if (!there) setDraft(note);
		},
		inDoc,
		openNote,
		large,
		...{ finishing, setFinishing, verdict, setVerdict, tray, setTray },
		setLarge,
		setOpenNote(id) {
			setOpenNote(id);
			setLarge(undefined);
			if (id !== draft?.id) setDraft(undefined);
		},
		write(id, text) {
			const note = noteOf(id);
			write(note, text).then(
				() => done(note, text),
				() => {
					type(typedName(review.place, note.anchor), text, note.anchor);
					setOpenNote((now) => (now === id ? undefined : now));
					setTrouble({
						says: "Your note could not be saved. The words are still here",
						note,
					});
				},
			);
		},
		ask: (id, text) => ask(noteOf(id), text),
		change: (op) =>
			void mark(op).catch(() => setTrouble({ says: "That could not be saved, so the note is as it was" })),
		trouble,
		forget: () => setTrouble(undefined),
		nameOf: (id) => typedName(review.place, noteOf(id)?.anchor),
	};
	return <DeskContext value={desk}>{children}</DeskContext>;
}
