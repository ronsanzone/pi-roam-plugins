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
import type { Film } from "../model/film.ts";
import { type Anchor, applyMark, type MarkOp, type Message, type Note } from "../model/marks.ts";
import { CLEARED, cleared, judge, type ReadState, type Since } from "../model/seen.ts";
import type { StandingTour } from "../model/tour.ts";
import type { Atlas, Facts, FileChange, Part, Review, Sym } from "../model/types.ts";
import { type Drawing, type Opened, useHost, type Way } from "./host.ts";

export interface View {
	part?: string;
	symbol?: string;
	path?: string;
	/** Counts up so that going to the same place twice scrolls there twice. */
	jump: number;
	/** `since`: the code again, as no more than what is new since it was read. */
	tab: "contracts" | "code" | "since";
	flow?: string;
	step: number;
	sequence: boolean;
	layer?: string;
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
	return index.part.has(anchor.part) ? anchor.part : undefined;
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
	/** Those said, and the one being started. */
	notes: Note[];
	/** Starts a note, or opens the one that is there. */
	annotate(anchor: Anchor, question?: string): void;
	openNote: string | undefined;
	setOpenNote(id: string | undefined): void;
	/** The size asked for the open note; until then it is as suits the screen. */
	large: boolean | undefined;
	setLarge(large: boolean): void;
	say(id: string, text: string, asked?: Message["asked"]): void;
	dropNote(id: string): void;
	/** Answers being written, by note. */
	writing: Map<string, string>;
}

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
	const refresh = useCallback(
		() =>
			host.review().then(
				(now) => {
					setNewer(undefined);
					setLoaded(now);
				},
				(error: Error) => setLoaded(error.message),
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
			const { review } = await host.review();
			if (over) return;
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
						<button type="button" className="quiet" onClick={refresh}>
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
	steps: storedSteps,
	since: storedSince,
	drawn,
	film: storedFilm,
	tour: storedTour,
	newer,
	show,
	again,
	children,
}: Opened & { again: Held | undefined; newer: number | undefined; show(): Promise<void>; children: ReactNode }) {
	const host = useHost();
	const [atlas, setAtlas] = useState(review.atlas);
	const [drawing, setDrawing] = useState<Desk["drawing"]>({ state: drawn ? "done" : "none" });
	const [older, setOlder] = useState(review.older === true);
	const [view, setView] = useState<View>(again?.view ?? { jump: 0, tab: "contracts", step: 0, sequence: false });
	const [kept, setKept] = useState(storedNotes);
	const [steps, setSteps] = useState(storedSteps);
	const [film, setFilm] = useState(storedFilm);
	const [filmState, setFilmState] = useState<Desk["filmState"]>(storedFilm ? "there" : "none");
	const [tour, setTour] = useState(storedTour);
	const [tourState, setTourState] = useState<Desk["tourState"]>(storedTour ? "there" : "none");
	const [draft, setDraft] = useState(again?.draft);
	const [openNote, setOpenNote] = useState(again?.openNote);
	const [large, setLarge] = useState(again?.large);
	// Written down at each change, as the next one may be up before this one is down.
	const own = useRef<Held>(undefined);
	useLayoutEffect(() => {
		const loaded = { review, notes: kept, steps, since: storedSince, drawn, film, tour };
		own.current = { loaded, view, openNote, large, draft, left: Number.POSITIVE_INFINITY };
		held.set(host.id, own.current);
	});
	useEffect(
		() => () => {
			if (held.get(host.id) === own.current) own.current!.left = Date.now();
		},
		[host.id],
	);
	const [writing, setWriting] = useState<Map<string, string>>(new Map());

	useEffect(() => {
		setAtlas(review.atlas);
		setOlder(review.older === true);
	}, [review]);
	useEffect(() => setKept(storedNotes), [storedNotes]);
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
	useEffect(() => host.watchMarks(review.place, setKept), [host.watchMarks, review.place]);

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
		(op: MarkOp) => {
			setKept((now) => applyMark(now, op));
			return host.mark(review.place, op);
		},
		[host.mark, review.place],
	);

	const go = useCallback(
		(asked: Partial<View>) => {
			// What is new in a part comes first, where something is.
			const news =
				asked.part &&
				asked.tab === "contracts" &&
				index.part.get(asked.part)?.files.some((f) => states.get(f) === "changed");
			const to = news ? { ...asked, tab: "since" as const } : asked;
			setView((v) => ({ ...v, ...to, ...(to.tour === undefined ? {} : { reached: to.tour }), jump: v.jump + 1 }));
		},
		[index, states],
	);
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
				tab: "code",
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
	const reading = view.part !== undefined;
	useEffect(() => {
		if (!reading) setOpenNote(undefined);
	}, [reading]);

	const notes = draft ? [...kept, draft] : kept;
	const say = (note: Note, text: string, asked?: Message["asked"]) => {
		const message: Message = { by: "me", text, ...(asked ? { asked } : {}) };
		setDraft(undefined);
		const said = mark({ do: "say", note: note.id, anchor: note.anchor, message });
		if (!asked) return;
		const show = (words: string | undefined) =>
			setWriting((all) => {
				const next = new Map(all);
				words === undefined ? next.delete(note.id) : next.set(note.id, words);
				return next;
			});
		said
			.then(() => host.ask(review.id, review.place, { ...note, messages: [...note.messages, message] }, show))
			.catch((error: Error) =>
				mark({ do: "say", note: note.id, message: { by: "model", text: `Not sent: ${error.message}` } }),
			)
			.finally(() => show(undefined));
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
		notes,
		annotate(anchor, question) {
			const there = notes.find((n) => JSON.stringify(n.anchor) === JSON.stringify(anchor));
			const note = there ?? { id: crypto.randomUUID(), anchor, messages: [] };
			setOpenNote(note.id);
			setLarge(undefined);
			if (question && !note.messages.length) say(note, question, "ask");
			else if (!there) setDraft(note);
		},
		openNote,
		large,
		setLarge,
		setOpenNote(id) {
			setOpenNote(id);
			setLarge(undefined);
			if (id !== draft?.id) setDraft(undefined);
		},
		say: (id, text, asked) => say(notes.find((n) => n.id === id)!, text, asked),
		dropNote: (id) => void mark({ do: "drop", note: id }),
		writing,
	};
	return <DeskContext value={desk}>{children}</DeskContext>;
}
