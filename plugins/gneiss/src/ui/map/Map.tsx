import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Link, Part, Sym } from "../../model/types.ts";
import { Count, Declared, Ring, stateOf, Weight } from "../bits.tsx";
import { comesFrom } from "../flow.ts";
import { homeOf, useDesk } from "../state.tsx";
import { bestLie, type Lie, plan } from "./layout.ts";
import { Scene } from "./scene.ts";

export interface Hover {
	part?: string;
	link?: number;
	/** Those of a chapter pointed at in the story. */
	parts?: string[];
}

export function Map_({ hover, setHover }: { hover: Hover; setHover(h: Hover): void }) {
	const { atlas, index, view: asked, go, open, annotate, states, notes } = useDesk();
	const view = asked.part && !index.part.has(asked.part) ? { ...asked, part: undefined } : asked;
	// A pointer on its way somewhere else lights nothing.
	const waiting = useRef(0);
	const point = useCallback(
		(to: Hover) => {
			clearTimeout(waiting.current);
			waiting.current = window.setTimeout(() => setHover(to), to.part || to.link !== undefined ? 70 : 120);
		},
		[setHover],
	);
	const [scene] = useState(() => new Scene());
	const frame = useRef<HTMLDivElement>(null);
	const [room, setRoom] = useState({ width: 1200, height: 900 });
	const settled = useRef<Lie>({ columns: 5, beside: true });
	// Beside the code the map keeps the rows it had: cards must stay where they were seen.
	const lie = useMemo(
		() => (view.part ? settled.current : bestLie(atlas, room.width - 52, room.height - 90)),
		[atlas, room, view.part],
	);
	settled.current = lie;
	const flow = atlas.flows.find((f) => f.id === view.flow);

	useLayoutEffect(() => {
		scene.root = frame.current;
		const watch = new ResizeObserver(([entry]) => {
			const { width, height } = entry!.contentRect;
			scene.resize(width, height);
			if (width) setRoom({ width, height });
		});
		watch.observe(frame.current!);
		return () => watch.disconnect();
	}, [scene]);

	useLayoutEffect(() => {
		const symbols = view.part
			? index.part
					.get(view.part)!
					.files.reduce((n, f) => n + (index.symbolsOf.get(f)?.filter((s) => s.kind !== "method").length ?? 0), 0)
			: 0;
		scene.setPlan(plan(atlas, view.part, symbols, lie), atlas.links);
		scene.paint();
	}, [scene, atlas, index, view.part, lie]);

	const step = flow?.steps[view.step];
	useLayoutEffect(() => {
		const layer = view.layer ? atlas.parts.filter((p) => p.layer === view.layer).map((p) => p.id) : [];
		// Beside the code the map stays close to the part; a walk on the open map keeps its whole route in view.
		const subject = flow ? flow.steps.map((s) => s.part) : layer;
		scene.look(view.part ? [view.part] : subject, flow && !view.part ? 172 : 0);
	}, [scene, atlas, view.part, view.layer, flow]);

	const path = useMemo(() => {
		const count = new Map<string, number>();
		return (flow?.steps ?? []).map((s, i) => {
			const slot = count.get(s.part) ?? 0;
			count.set(s.part, slot + 1);
			return { part: s.part, slot, from: comesFrom(flow!.steps, i) };
		});
	}, [flow]);
	useLayoutEffect(() => scene.setPath(path), [scene, path]);

	// Two fingers move, a pinch zooms, a drag moves.
	useEffect(() => {
		const el = frame.current!;
		const wheel = (e: WheelEvent) => {
			e.preventDefault();
			const at = el.getBoundingClientRect();
			if (e.ctrlKey || e.metaKey) scene.zoom(Math.exp(-e.deltaY * 0.012), e.clientX - at.left, e.clientY - at.top);
			else scene.pan(-e.deltaX, -e.deltaY);
		};
		el.addEventListener("wheel", wheel, { passive: false });
		return () => el.removeEventListener("wheel", wheel);
	}, [scene]);
	const drag = useRef<{ x: number; y: number; far: boolean } | null>(null);
	const fingers = useRef(new Map<number, { x: number; y: number }>());
	const lift = (e: { pointerId: number }) => {
		fingers.current.delete(e.pointerId);
		if (fingers.current.size) return;
		// The click that ends a drag comes after this, and must still find it.
		const ended = drag.current;
		setTimeout(() => {
			if (drag.current === ended) drag.current = null;
		});
	};

	const most = Math.max(...[...index.weight.values()].map((w) => w.add + w.del), 1);
	const lit = useMemo(() => {
		if (flow) return new Set(flow.steps.map((s) => s.part));
		if (view.layer) return new Set(atlas.parts.filter((p) => p.layer === view.layer).map((p) => p.id));
		if (hover.parts) return new Set(hover.parts);
		const from = hover.part ?? view.part;
		if (from) return new Set(around(from, atlas.links));
		if (hover.link !== undefined) return new Set([atlas.links[hover.link]!.from, atlas.links[hover.link]!.to]);
		return null;
	}, [flow, view.layer, view.part, hover, atlas]);
	const near = hover.part ?? view.part;
	// Which labels show decides where they go.
	// biome-ignore lint: asked for by what is pointed at
	useLayoutEffect(() => scene.paint(), [scene, near, hover.link]);
	const strong = (link: Link, i: number) =>
		hover.link === i || (near !== undefined && (link.from === near || link.to === near));

	return (
		<div
			className="map"
			ref={frame}
			data-busy={lit !== null || undefined}
			data-flow={flow ? true : undefined}
			data-beside={lie.beside || undefined}
			onPointerDown={(e) => {
				if (e.button !== 0) return;
				fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
				if (fingers.current.size === 1) drag.current = { x: e.clientX, y: e.clientY, far: false };
			}}
			onPointerMove={(e) => {
				const d = drag.current;
				const finger = fingers.current.get(e.pointerId);
				if (!d || !finger) return;
				if (fingers.current.size === 2) {
					const other = [...fingers.current].find(([id]) => id !== e.pointerId)![1];
					const apart = (p: { x: number; y: number }) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
					const now = { x: e.clientX, y: e.clientY };
					const box = frame.current!.getBoundingClientRect();
					scene.zoom(
						apart(now) / apart(finger),
						(now.x + other.x) / 2 - box.left,
						(now.y + other.y) / 2 - box.top,
					);
					scene.pan((now.x - finger.x) / 2, (now.y - finger.y) / 2);
					fingers.current.set(e.pointerId, now);
					d.far = true;
					return;
				}
				if (!d.far && Math.hypot(e.clientX - d.x, e.clientY - d.y) < (e.pointerType === "touch" ? 9 : 4)) return;
				if (!d.far) frame.current!.setPointerCapture(e.pointerId);
				d.far = true;
				scene.pan(e.clientX - finger.x, e.clientY - finger.y);
				fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
			}}
			onPointerUp={lift}
			onPointerCancel={lift}
			onClickCapture={(e) => {
				if (drag.current?.far) e.stopPropagation();
			}}
			onClick={(e) => {
				if (e.target === frame.current || (e.target as Element).tagName === "svg")
					go({ part: undefined, layer: undefined });
			}}
		>
			{atlas.layers.map((layer, i) => (
				<div key={layer.id} className="plate" ref={(el) => hold(scene.plates, i, 0, el)}>
					<div className="ground" data-off={(view.layer && view.layer !== layer.id) || undefined}>
						<button
							type="button"
							onClick={() =>
								go({ layer: view.layer === layer.id ? undefined : layer.id, part: undefined, flow: undefined })
							}
						>
							{layer.id !== "aside" && atlas.by === "model" && <i>{i + 1}</i>}
							<b>{layer.name}</b> <span>{layer.about}</span>
						</button>
					</div>
				</div>
			))}
			<svg className="links" aria-hidden="true">
				<defs>
					{(["same", "added", "removed"] as const).map((change) => (
						<marker
							key={change}
							id={`tip-${change}`}
							data-change={change}
							viewBox="0 0 8 8"
							refX="6.5"
							refY="4"
							markerWidth={5}
							markerHeight={5}
							markerUnits="strokeWidth"
							orient="auto"
						>
							<path d="M0.5,0.8L7,4L0.5,7.2z" />
						</marker>
					))}
				</defs>
				{atlas.links.map((link, i) => (
					<g
						key={`${link.from}>${link.to}`}
						data-change={link.change}
						data-guess={link.evidence === 0 || undefined}
						data-on={strong(link, i) || undefined}
					>
						<path
							ref={(el) => hold(scene.links, i, 0, el)}
							className="line"
							markerEnd={`url(#tip-${link.change})`}
							style={{ strokeWidth: `calc(${1.1 + Math.min(2.4, Math.log10(link.evidence + 1))}px * var(--k))` }}
						/>
						<path
							ref={(el) => hold(scene.links, i, 1, el)}
							className="grab"
							// A finger leaves nothing it was on.
							onPointerEnter={(e) => e.pointerType === "mouse" && point({ link: i })}
							onPointerLeave={() => point({})}
							onClick={() => annotate({ kind: "link", part: link.from, to: link.to })}
						/>
					</g>
				))}
			</svg>
			<div className="over">
				{atlas.links.map((link, i) => (
					<span
						key={`${link.from}>${link.to}`}
						className="linklabel"
						data-show={(strong(link, i) && !flow) || undefined}
						data-change={link.change}
						ref={(el) => hold1(scene.labels, i, el)}
					>
						{link.label}
					</span>
				))}
			</div>
			{flow && (
				<svg className="links route" aria-hidden="true">
					{flow.steps.map((s, i) => (
						<path
							// biome-ignore lint/suspicious/noArrayIndexKey: steps have no other name
							key={i}
							data-change={s.change}
							data-past={i <= view.step || undefined}
							ref={(el) => hold1(scene.legs, i, el)}
						/>
					))}
				</svg>
			)}
			{atlas.layers.map((layer, i) => (
				<div key={layer.id} className="plate deck" ref={(el) => hold(scene.plates, i, 1, el)}>
					{atlas.parts
						.filter((p) => p.layer === layer.id)
						.map((part) => (
							<Card
								key={part.id}
								part={part}
								scene={scene}
								most={most}
								weight={index.weight.get(part.id)!}
								opened={view.part === part.id}
								symbol={view.symbol}
								off={lit !== null && !lit.has(part.id)}
								hot={hover.part === part.id || (flow !== undefined && step?.part === part.id)}
								state={stateOf(part.files, states)}
								notes={notes.filter((n) => homeOf(n.anchor, index) === part.id && n.messages.length).length}
								symbols={index.symbolsOf}
								byId={index.symbol}
								onHover={point}
								onOpen={go}
								onSymbol={open}
							/>
						))}
				</div>
			))}
			<div className="over">
				{flow?.steps.map((s, i) => (
					<button
						type="button"
						// biome-ignore lint: steps have no other name
						key={i}
						className="stop"
						data-change={s.change}
						data-on={i === view.step || undefined}
						data-past={i < view.step || undefined}
						ref={(el) => {
							hold1(scene.stops, i, el);
							if (el) scene.paint();
						}}
						onClick={() => go({ step: i })}
					>
						{i + 1}
					</button>
				))}
			</div>
		</div>
	);
}

function around(part: string, links: Link[]): string[] {
	return [part, ...links.flatMap((l) => (l.from === part ? [l.to] : l.to === part ? [l.from] : []))];
}
function hold<K, E>(map: Map<K, (E | null)[]>, key: K, slot: number, el: E | null): void {
	const all = map.get(key) ?? [null, null];
	all[slot] = el;
	map.set(key, all);
}
function hold1<K, E>(map: Map<K, E>, key: K, el: E | null): void {
	if (el) map.set(key, el);
	else map.delete(key);
}

const Card = memo(function Card(props: {
	part: Part;
	scene: Scene;
	most: number;
	weight: { add: number; del: number; noise: number };
	opened: boolean;
	symbol: string | undefined;
	off: boolean;
	hot: boolean;
	state: ReturnType<typeof stateOf>;
	notes: number;
	symbols: Map<string, Sym[]>;
	byId: Map<string, Sym>;
	onHover(h: Hover): void;
	onOpen(to: { part: string; path: undefined; symbol: undefined; tab: "contracts" }): void;
	onSymbol(id: string): void;
}) {
	const { part, scene, most, weight, opened, off, hot, state, notes, symbols } = props;
	const top = useMemo(
		() =>
			opened
				? part.files
						.flatMap((f) => symbols.get(f) ?? [])
						.filter((s) => s.kind !== "method")
						.sort((a, b) => b.add + b.del + (b.exported ? 30 : 0) - (a.add + a.del + (a.exported ? 30 : 0)))
						.slice(0, 14)
				: [],
		[opened, part, symbols],
	);
	return (
		<div
			className="card"
			ref={(el) => {
				hold1(scene.cards, part.id, el);
				if (el) scene.paint();
			}}
			data-change={part.change}
			data-open={opened || undefined}
			data-off={off || undefined}
			data-hot={hot || undefined}
			data-read={state === "read" || undefined}
			onClick={() => props.onOpen({ part: part.id, path: undefined, symbol: undefined, tab: "contracts" })}
			onPointerEnter={(e) => e.pointerType === "mouse" && props.onHover({ part: part.id })}
			onPointerLeave={() => props.onHover({})}
		>
			<button type="button" className="face">
				<span className="name">
					<span>{part.name}</span>
					<Ring state={state} />
				</span>
				<span className="role">{part.role}</span>
			</button>
			{!opened && (
				<div className="decls">
					{part.show.map((id) => {
						const symbol = props.byId.get(id)!;
						return (
							<button
								type="button"
								key={id}
								data-change={symbol.change}
								onClick={(e) => {
									e.stopPropagation();
									props.onSymbol(id);
								}}
							>
								<Declared symbol={symbol} />
							</button>
						);
					})}
				</div>
			)}
			<span className="foot">
				<Weight {...weight} most={most} />
				<Count {...weight} />
			</span>
			{notes > 0 && <span className="noted">{notes}</span>}
			{opened && (
				<div className="inside">
					{top.map((s) => (
						<button
							type="button"
							key={s.id}
							data-change={s.change}
							data-on={props.symbol === s.id || undefined}
							onClick={(e) => {
								e.stopPropagation();
								props.onSymbol(s.id);
							}}
						>
							{s.name}
						</button>
					))}
				</div>
			)}
		</div>
	);
});
