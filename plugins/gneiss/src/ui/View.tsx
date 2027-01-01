import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Find } from "./Find.tsx";
import { FindingsPage } from "./Findings.tsx";
import { Finish } from "./Finish.tsx";
import { First } from "./First.tsx";
import { Foot } from "./Foot.tsx";
import { Player } from "./film/Player.tsx";
import { type Host, HostContext } from "./host.ts";
import { type Hover, Map_ } from "./map/Map.tsx";
import { floats, Panel } from "./notes/Panel.tsx";
import { Tray } from "./notes/Thread.tsx";
import { backFrom } from "./Reach.tsx";
import { Round } from "./Round.tsx";
import { CodeWorkers } from "./reader/Code.tsx";
import { Reader } from "./reader/Reader.tsx";
import { Story } from "./Story.tsx";
import { DeskProvider, useDesk } from "./state.tsx";
import { Beside, Onward, Words } from "./tour/Tour.tsx";
import { Caption, Sequence } from "./Walk.tsx";

function App() {
	const {
		review,
		atlas,
		index,
		view: asked,
		go,
		walk,
		film,
		tour,
		notes,
		openNote,
		finishing,
		setFinishing,
		tray,
		setTray,
		inDoc,
	} = useDesk();
	// A map drawn again may not have the part that was open.
	const view = asked.part && !index.part.has(asked.part) ? { ...asked, part: undefined } : asked;
	const [hover, setHover] = useState<Hover>({});
	const [finding, setFinding] = useState(false);
	const [tall, setTall] = useState(false);
	const [watching, setWatching] = useState(false);
	const flow = atlas.flows.find((f) => f.id === view.flow);
	const round = view.round === true && !view.part;
	const touring = tour !== null && view.tour !== undefined && !view.part && !round;

	// Keys count while something in here has the focus: beside a chat they are the chat's.
	const key = (e: KeyboardEvent) => {
		if ((e.target as Element).closest("input,textarea,select")) return;
		if (e.key === "/" || (e.key === "k" && e.metaKey)) {
			e.preventDefault();
			return setFinding(true);
		}
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.key === "Escape" && view.finds !== undefined) return go({ finds: backFrom(view.finds) });
		if (e.key === "Escape" && view.first) return go({ first: false });
		if (view.finds !== undefined || view.first) return;
		if (e.key === "Escape")
			return go(
				view.part || round
					? { part: undefined, symbol: undefined, path: undefined, round: false }
					: view.tour !== undefined
						? { tour: undefined }
						: view.flow
							? { flow: undefined, sequence: false }
							: { layer: undefined },
			);
		if (touring) {
			const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
			if (by) go({ tour: Math.max(0, Math.min(tour.chapters.length + 1, view.tour! + by)) });
			return;
		}
		if (flow && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
			walk(view.step + (e.key === "ArrowRight" ? 1 : -1));
			return;
		}
		const by = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
		if (by && view.part) {
			e.preventDefault();
			const layer = atlas.layers.findIndex((l) => l.id === index.part.get(view.part!)!.layer);
			const row = atlas.parts.filter((p) => p.layer === atlas.layers[layer]!.id);
			if (by[0])
				return go({
					part: row[(row.findIndex((p) => p.id === view.part) + by[0] + row.length) % row.length]!.id,
					symbol: undefined,
					path: undefined,
				});
			// Down and up follow the links first, then the layers.
			const linked = atlas.links
				.filter((l) => (by[1]! > 0 ? l.from : l.to) === view.part)
				.sort((a, b) => b.evidence - a.evidence)[0];
			const next = linked
				? by[1]! > 0
					? linked.to
					: linked.from
				: atlas.parts.find((p) => p.layer === atlas.layers[layer + by[1]!]?.id)?.id;
			if (next) go({ part: next, symbol: undefined, path: undefined });
		}
	};
	const root = useRef<HTMLElement>(null);
	useEffect(() => root.current!.focus({ preventScroll: true }), []);
	const note = notes.find((n) => n.id === openNote);
	return (
		<main
			ref={root}
			tabIndex={-1}
			data-tall={tall || undefined}
			data-reading={view.part || round ? true : undefined}
			data-touring={touring ? (view.tour === 0 ? "opening" : "chapter") : undefined}
			onKeyDown={key}
			onClick={(e) => {
				// A button pressed with the pointer hands the keys back to the map.
				if (e.detail > 0 && !(document.activeElement as Element)?.closest("input,textarea"))
					root.current!.focus({ preventScroll: true });
			}}
		>
			<Story
				watch={() => setWatching(true)}
				find={() => setFinding(true)}
				point={(parts) => setHover(parts ? { parts } : {})}
			/>
			{touring && (
				<div className="said-here" key={view.tour}>
					<Words />
				</div>
			)}
			<div className="field">
				<div className="within">
					{view.sequence && flow ? <Sequence /> : <Map_ hover={hover} setHover={setHover} />}
					<div className="tools">
						<button type="button" onClick={() => setFinding(true)}>
							Find <kbd>/</kbd>
						</button>
					</div>
					<Caption hover={hover} />
				</div>
				{note && floats(note, index.file, round || inDoc) && <Panel key={note.id} note={note} onTall={setTall} />}
			</div>
			{touring && <Beside />}
			{touring && <Onward />}
			{view.part && <Reader />}
			{round && <Round key={review.id} />}
			<Foot only={touring} tray={() => setTray(!tray)} finish={() => setFinishing(!finishing)} />
			{tray && (
				<div className="over-all">
					<Tray close={() => setTray(false)} />
				</div>
			)}
			{view.first && <First />}
			{view.finds !== undefined && <FindingsPage />}
			{finishing && <Finish close={() => setFinishing(false)} />}
			{watching && film && (
				<Player
					close={() => {
						setWatching(false);
						root.current!.focus({ preventScroll: true });
					}}
				/>
			)}
			{finding && <Find close={() => setFinding(false)} />}
		</main>
	);
}

/** The whole of it, for whoever hosts it. */
export function View({ host }: { host: Host }) {
	return (
		<HostContext value={host}>
			<div className="gneiss" style={{ colorScheme: host.dark ? "dark" : "light" }}>
				<CodeWorkers>
					<DeskProvider>
						<App />
					</DeskProvider>
				</CodeWorkers>
			</div>
		</HostContext>
	);
}
