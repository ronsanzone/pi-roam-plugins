import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useHost } from "../host.ts";
import { useDesk } from "../state.tsx";
import { cut, type Look, Pen, type Shot } from "./cut.ts";

const NAMES = ["ink", "soft", "card", "sheet", "rule", "edge", "add", "del", "way", "field"] as const;
/** The page's colors as plain values: a canvas knows no variables. */
function lookOf(el: HTMLElement): Look {
	const probe = document.createElement("i");
	el.append(probe);
	const read = (property: "color" | "fontFamily", name: string) => {
		probe.style[property] = `var(--${name})`;
		return getComputedStyle(probe)[property];
	};
	const colors = Object.fromEntries(NAMES.map((n) => [n, read("color", n)]));
	const look = { ...colors, sans: read("fontFamily", "sans"), mono: read("fontFamily", "mono") } as unknown as Look;
	probe.remove();
	return look;
}

export function Player({ close }: { close(): void }) {
	const { film, atlas, review, index, go, open } = useDesk();
	const { dark } = useHost();
	const root = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const [room, setRoom] = useState<{ w: number; h: number }>();
	const still = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);

	useLayoutEffect(() => {
		const watch = new ResizeObserver(([entry]) => {
			const { width, height } = entry!.contentRect;
			if (width && height) setRoom({ w: width, h: height });
		});
		watch.observe(canvas.current!.parentElement!);
		root.current!.focus();
		return () => watch.disconnect();
	}, []);

	const [fonts, setFonts] = useState(0);
	useEffect(() => void document.fonts.ready.then(() => setFonts(1)), []);
	// biome-ignore lint: the look changes with dark and light, widths with the fonts
	const shots = useMemo(
		() =>
			room && film
				? cut(film, atlas, review.facts, lookOf(root.current!), canvas.current!.getContext("2d")!, room)
				: [],
		[film, atlas, review, room, dark, fonts],
	);
	const starts = useMemo(() => {
		const all = [0];
		for (const s of shots) all.push(all.at(-1)! + s.seconds);
		return all;
	}, [shots]);
	const total = starts.at(-1)!;

	// Where it is, as scene and second, so that another size of room keeps the place.
	const clock = useRef({ shot: 0, t: 0 });
	const [playing, setPlaying] = useState(!still);
	const [, tick] = useState(0);
	const paint = () => {
		const shot = shots[clock.current.shot];
		const c = canvas.current?.getContext("2d");
		if (!shot || !c || !room) return;
		const dpr = devicePixelRatio;
		const [w, h] = [Math.round(room.w * dpr), Math.round(room.h * dpr)];
		if (c.canvas.width !== w || c.canvas.height !== h) Object.assign(c.canvas, { width: w, height: h });
		c.setTransform(dpr, 0, 0, dpr, 0, 0);
		c.clearRect(0, 0, room.w, room.h);
		const leave =
			clock.current.shot === shots.length - 1
				? 0
				: Math.min(1, Math.max(0, (clock.current.t - shot.seconds + 0.25) / 0.25));
		// From the files to the map nothing goes away: they fly.
		c.canvas.style.opacity = String(clock.current.shot === 0 ? 1 : 1 - leave);
		shot.draw(new Pen(c, looks.current!), clock.current.t);
	};
	const looks = useRef<Look>(undefined);
	useLayoutEffect(() => {
		if (root.current) looks.current = lookOf(root.current);
		paint();
	});

	useEffect(() => {
		if (!playing || !shots.length) return;
		let last = performance.now();
		let frame = requestAnimationFrame(function run(now) {
			const at = clock.current;
			at.t += Math.min(0.1, (now - last) / 1000);
			last = now;
			if (at.t >= shots[at.shot]!.seconds) {
				if (at.shot === shots.length - 1) {
					at.t = shots[at.shot]!.seconds;
					setPlaying(false);
					return;
				}
				at.shot++;
				at.t = 0;
			}
			tick((n) => n + 1);
			frame = requestAnimationFrame(run);
		});
		return () => cancelAnimationFrame(frame);
	}, [playing, shots]);

	const seek = (seconds: number) => {
		const to = Math.min(total - 0.01, Math.max(0, seconds));
		const shot = Math.max(
			0,
			starts.findLastIndex((s) => s <= to),
		);
		clock.current = { shot: Math.min(shot, shots.length - 1), t: to - starts[shot]! };
		tick((n) => n + 1);
	};
	/** To a scene: its start when playing, its finished picture when not. */
	const toShot = (n: number) => {
		const shot = Math.min(shots.length - 1, Math.max(0, n));
		clock.current = { shot, t: playing ? 0 : shots[shot]!.seconds - 0.3 };
		tick((k) => k + 1);
	};
	const play = () => {
		if (!playing && now >= total - 0.05) clock.current = { shot: 0, t: 0 };
		setPlaying(!playing);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, when there is something to show
	useEffect(() => {
		if (still && shots.length) toShot(0);
	}, [shots.length > 0]);

	const shot: Shot | undefined = shots[clock.current.shot];
	const now = (starts[clock.current.shot] ?? 0) + clock.current.t;
	const said = shot?.says.findLast((s) => s.at <= clock.current.t)?.text;
	const toPart = (part: string) => {
		close();
		go({
			part,
			path: undefined,
			symbol: undefined,
			tab: "contracts",
			flow: undefined,
			layer: undefined,
			sequence: false,
		});
	};
	const keys = (e: KeyboardEvent) => {
		const act = {
			Escape: close,
			" ": play,
			ArrowRight: () => toShot(clock.current.shot + 1),
			ArrowLeft: () => toShot(clock.current.shot - (clock.current.t > 1.5 ? 0 : 1)),
		}[e.key];
		e.stopPropagation();
		if (!act || (e.key === " " && (e.target as Element).closest("button"))) return;
		e.preventDefault();
		act();
	};

	return (
		<div className="player" ref={root} tabIndex={-1} onKeyDown={keys} role="dialog" aria-label="Explainer">
			<div className="told">
				<h2>{shot?.title}</h2>
				<p>{shot?.line}</p>
				<button type="button" className="quiet" onClick={close}>
					Close
				</button>
			</div>
			<div className="screen">
				<canvas
					ref={canvas}
					onClick={(e) => {
						const at = e.currentTarget.getBoundingClientRect();
						const [x, y] = [e.clientX - at.left, e.clientY - at.top];
						const hit = shot?.hits.find(
							(h) => x >= h.x - 4 && x <= h.x + h.w + 4 && y >= h.y - 4 && y <= h.y + h.h + 4,
						);
						hit ? toPart(hit.part) : play();
					}}
				/>
			</div>
			<div className="said-now" aria-live="polite">
				{shot?.look ? (
					<ol>
						{shot.look.map((l, i) => (
							<li key={l.part} data-on={clock.current.t > 0.8 + i * 1.6 || undefined}>
								<button type="button" onClick={() => toPart(l.part)}>
									<b>{index.part.get(l.part)?.name}</b> {l.ask}
								</button>
							</li>
						))}
					</ol>
				) : (
					<p key={said}>{said}</p>
				)}
				{shot && shot.sources.length > 0 && (
					<div className="sources">
						In the code:
						{shot.sources.map((s) => (
							<button
								type="button"
								key={s}
								title={s}
								onClick={() => {
									close();
									open(s);
								}}
							>
								{s.split("#")[1] ?? s.split("/").at(-1)}
							</button>
						))}
					</div>
				)}
			</div>
			<div className="controls">
				<button type="button" className="main" onClick={play}>
					{playing ? "Pause" : now >= total - 0.05 ? "Again" : "Play"}
				</button>
				<div className="track">
					{shots.map((s, i) => (
						<button
							type="button"
							key={`${i}${s.title}`}
							style={{ flexGrow: s.seconds }}
							aria-label={s.title}
							title={s.title}
							onClick={(e) => {
								const r = e.currentTarget.getBoundingClientRect();
								seek(starts[i]! + ((e.clientX - r.left) / r.width) * s.seconds);
							}}
						>
							<i style={{ width: `${Math.min(100, Math.max(0, ((now - starts[i]!) / s.seconds) * 100))}%` }} />
						</button>
					))}
				</div>
				<small>
					{clocked(now)} / {clocked(total)}
				</small>
			</div>
		</div>
	);
}
const clocked = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
