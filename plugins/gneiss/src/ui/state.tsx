import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { checkAtlas, type Drawn } from "../engine/atlas-model.ts";
import type { Film } from "../model/film.ts";
import { type Anchor, applyMark, type MarkOp, type Marks, type Message, type Note } from "../model/marks.ts";
import type { Tour } from "../model/tour.ts";
import type { Atlas, Facts, FileChange, Part, Review, Sym } from "../model/types.ts";
import { type Drawing, useHost } from "./host.ts";

export interface View {
	part?: string;
	symbol?: string;
	path?: string;
	/** Counts up so that going to the same place twice scrolls there twice. */
	jump: number;
	tab: "contracts" | "code";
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
	tour: Tour | null;
	tourState: "none" | "writing" | "there" | { failed: string };
	askTour(): void;
	refresh(): void;
	view: View;
	go(to: Partial<View>): void;
	/** To a step of the flow being walked. With the code open, the code comes along. */
	walk(step: number): void;
	/** To a symbol or a file, wherever it is. */
	open(symbol: string): void;
	read: Set<string>;
	markRead(paths: string[], read: boolean): void;
	/** Those said, and the one being started. */
	notes: Note[];
	/** Starts a note, or opens the one that is there. */
	annotate(anchor: Anchor, question?: string): void;
	openNote: string | undefined;
	setOpenNote(id: string | undefined): void;
	say(id: string, text: string, asked?: Message["asked"]): void;
	dropNote(id: string): void;
	/** Answers being written, by note. */
	writing: Map<string, string>;
}

const DeskContext = createContext<Desk | null>(null);
export const useDesk = () => useContext(DeskContext)!;

type Loaded = { review: Review; marks: Marks; drawn: boolean; film: Film | null; tour: Tour | null };

/** Read again with nothing new in it: what is on screen stays as it is. */
const same = (was: Loaded | string | null, now: Loaded) =>
	was !== null &&
	typeof was !== "string" &&
	was.review.id === now.review.id &&
	was.drawn === now.drawn &&
	was.review.older === now.review.older &&
	Boolean(was.film) === Boolean(now.film) &&
	Boolean(was.tour) === Boolean(now.tour);

export function DeskProvider({ children }: { children: ReactNode }) {
	const host = useHost();
	const [loaded, setLoaded] = useState<Loaded | string | null>(null);
	const refresh = useCallback(
		() =>
			host.review().then(
				(now) => setLoaded((was) => (same(was, now) ? was : now)),
				(error: Error) => setLoaded((now) => (now && typeof now !== "string" ? now : error.message)),
			),
		[host.review],
	);
	useEffect(() => void refresh(), [refresh]);
	useEffect(() => host.watchCode(refresh), [host.watchCode, refresh]);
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
				<p>Nothing changed in {loaded.review.source.label}.</p>
				<button type="button" className="main" onClick={refresh}>
					Look again
				</button>
			</div>
		);
	return (
		<Desk key={loaded.review.place} {...loaded} refresh={refresh}>
			{children}
		</Desk>
	);
}

function Desk({
	review,
	marks: stored,
	drawn,
	film: storedFilm,
	tour: storedTour,
	refresh,
	children,
}: Loaded & { refresh(): void; children: ReactNode }) {
	const host = useHost();
	const [atlas, setAtlas] = useState(review.atlas);
	const [drawing, setDrawing] = useState<Desk["drawing"]>({ state: drawn ? "done" : "none" });
	const [older, setOlder] = useState(review.older === true);
	const [view, setView] = useState<View>({ jump: 0, tab: "contracts", step: 0, sequence: false });
	const [marks, setMarks] = useState(stored);
	const [film, setFilm] = useState(storedFilm);
	const [filmState, setFilmState] = useState<Desk["filmState"]>(storedFilm ? "there" : "none");
	const [tour, setTour] = useState(storedTour);
	const [tourState, setTourState] = useState<Desk["tourState"]>(storedTour ? "there" : "none");
	const [draft, setDraft] = useState<Note>();
	const [openNote, setOpenNote] = useState<string>();
	const [writing, setWriting] = useState<Map<string, string>>(new Map());

	useEffect(() => {
		setAtlas(review.atlas);
		setOlder(review.older === true);
	}, [review]);
	useEffect(() => setMarks(stored), [stored]);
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
	useEffect(() => host.watchMarks(review.place, setMarks), [host.watchMarks, review.place]);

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
	const read = useMemo(() => {
		const keys = new Set(marks.read);
		return new Set(review.facts.files.filter((f) => keys.has(`${f.path}@${f.hash}`)).map((f) => f.path));
	}, [marks.read, review]);
	const mark = useCallback(
		(op: MarkOp) => {
			setMarks((now) => applyMark(now, op));
			return host.mark(review.place, op);
		},
		[host.mark, review.place],
	);

	const go = useCallback(
		(to: Partial<View>) =>
			setView((v) => ({ ...v, ...to, ...(to.tour === undefined ? {} : { reached: to.tour }), jump: v.jump + 1 })),
		[],
	);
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
	// biome-ignore lint: goes when the host says so
	useEffect(() => {
		const at = host.place?.at;
		if (at === undefined) return;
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

	const notes = draft ? [...marks.notes, draft] : marks.notes;
	const say = (note: Note, text: string, asked?: Message["asked"]) => {
		const message: Message = { by: "me", text, ...(asked ? { asked } : {}) };
		setDraft(undefined);
		const kept = mark({ do: "say", note: note.id, anchor: note.anchor, message });
		if (!asked) return;
		const show = (words: string | undefined) =>
			setWriting((all) => {
				const next = new Map(all);
				words === undefined ? next.delete(note.id) : next.set(note.id, words);
				return next;
			});
		kept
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
		refresh,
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
		markRead: (paths, on) => void mark({ do: "read", keys: paths.map((p) => `${p}@${index.file.get(p)!.hash}`), on }),
		notes,
		annotate(anchor, question) {
			const there = notes.find((n) => JSON.stringify(n.anchor) === JSON.stringify(anchor));
			const note = there ?? { id: crypto.randomUUID(), anchor, messages: [] };
			setOpenNote(note.id);
			if (question && !note.messages.length) say(note, question, "ask");
			else if (!there) setDraft(note);
		},
		openNote,
		setOpenNote(id) {
			setOpenNote(id);
			if (id !== draft?.id) setDraft(undefined);
		},
		say: (id, text, asked) => say(notes.find((n) => n.id === id)!, text, asked),
		dropNote: (id) => void mark({ do: "drop", note: id }),
		writing,
	};
	return <DeskContext value={desk}>{children}</DeskContext>;
}
