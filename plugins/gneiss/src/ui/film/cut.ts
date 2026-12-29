import type { Film, Scene } from "../../model/film.ts";
import type { Atlas, Change, Facts } from "../../model/types.ts";

/** The colors and faces of the page, as a canvas takes them. */
export interface Look {
	ink: string;
	soft: string;
	card: string;
	sheet: string;
	rule: string;
	edge: string;
	add: string;
	del: string;
	way: string;
	field: string;
	sans: string;
	mono: string;
}
export interface Hit {
	x: number;
	y: number;
	w: number;
	h: number;
	part: string;
}
/** One scene, ready to be drawn at any instant of it. */
export interface Shot {
	title: string;
	line: string;
	/** Said under the picture, each from its time on. */
	says: { at: number; text: string }[];
	sources: string[];
	seconds: number;
	draw(c: Pen, t: number): void;
	hits: Hit[];
	/** The questions at the end. */
	look?: Film["look"];
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ramp = (t: number, at: number, long: number) => clamp((t - at) / long);
const smooth = (n: number) => n * n * (3 - 2 * n);
const settle = (n: number) => 1 - (1 - n) ** 4;
const swing = (n: number) => (n < 0.5 ? 8 * n ** 4 : 1 - 8 * (1 - n) ** 4);
/** How long a line takes to read, for eyes that also watch. */
const reading = (...texts: (string | undefined)[]) => Math.max(1.3, texts.join(" ").split(/\s+/).length / 3.4 + 0.5);

/** A canvas with the few things a scene is made of. */
export class Pen {
	readonly c: CanvasRenderingContext2D;
	readonly look: Look;
	constructor(c: CanvasRenderingContext2D, look: Look) {
		this.c = c;
		this.look = look;
	}
	box(
		x: number,
		y: number,
		w: number,
		h: number,
		fill: string | null,
		line: string | null,
		alpha: number,
		wide = 1,
		dashed = false,
		round = 5,
	): void {
		if (alpha <= 0.004) return;
		const { c } = this;
		c.globalAlpha = alpha;
		c.beginPath();
		c.roundRect(x, y, w, h, round);
		if (fill) {
			c.fillStyle = fill;
			c.fill();
		}
		if (line) {
			c.strokeStyle = line;
			c.lineWidth = wide;
			c.setLineDash(dashed ? [4, 3] : []);
			c.stroke();
		}
	}
	text(
		text: string,
		x: number,
		y: number,
		size: number,
		color: string,
		alpha: number,
		weight = 400,
		mono = false,
	): void {
		if (alpha <= 0.004) return;
		const { c } = this;
		c.globalAlpha = alpha;
		c.font = font(this.look, size, weight, mono);
		c.fillStyle = color;
		c.textBaseline = "middle";
		c.fillText(text, x, y);
	}
	line(points: [number, number][], color: string, alpha: number, wide = 1.5): void {
		if (alpha <= 0.004) return;
		const { c } = this;
		c.globalAlpha = alpha;
		c.strokeStyle = color;
		c.lineWidth = wide;
		c.setLineDash([]);
		c.beginPath();
		points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
		c.stroke();
	}
	dot(x: number, y: number, r: number, color: string, alpha: number): void {
		if (alpha <= 0.004) return;
		const { c } = this;
		c.globalAlpha = alpha;
		c.fillStyle = color;
		c.beginPath();
		c.arc(x, y, r, 0, Math.PI * 2);
		c.fill();
	}
	seeker(x: number, y: number, alpha: number): void {
		this.dot(x, y, 10, this.look.way, alpha * 0.25);
		this.dot(x, y, 5.5, this.look.way, alpha);
	}
}
const font = (look: Look, size: number, weight: number, mono: boolean) =>
	`${weight} ${size}px ${mono ? look.mono : look.sans}`;

interface Room {
	w: number;
	h: number;
}
type Measure = (text: string, size: number, weight?: number, mono?: boolean) => number;
/** A picture at its own size, and where in the room that puts it. */
interface Picture {
	w: number;
	h: number;
	seconds: number;
	says?: Shot["says"];
	draw(c: Pen, t: number): void;
}

/** The whole explainer, laid out for a room of this size. */
export function cut(
	film: Film,
	atlas: Atlas,
	facts: Facts,
	look: Look,
	measure: CanvasRenderingContext2D,
	room: Room,
): Shot[] {
	const width: Measure = (text, size, weight = 400, mono = false) => {
		measure.font = font(look, size, weight, mono);
		return measure.measureText(text).width;
	};
	const map = cast(atlas, facts, width, room);
	return [
		opening(atlas, facts, map),
		grouping(film, atlas, map),
		...film.scenes.map((scene): Shot => {
			const picture = draws[scene.kind](scene as never, look, width, room);
			const k = Math.min(1.45, room.w / picture.w, room.h / picture.h);
			// Pictures keep to the left, under their title, and a little above the middle.
			const y = Math.max(0, (room.h - picture.h * k) * 0.36);
			return {
				title: scene.title,
				line: scene.line,
				sources: scene.sources,
				says: [...(picture.says ?? []), { at: picture.seconds, text: scene.say }],
				seconds: picture.seconds + reading(scene.say) + 0.6,
				hits: [],
				draw(pen, t) {
					pen.c.save();
					pen.c.translate(0, y);
					pen.c.scale(k, k);
					picture.draw(pen, t);
					pen.c.restore();
				},
			};
		}),
		ending(film, map),
	];
}

// ── The files, and the map they make ───────────────────────────────────────────────────────────

interface Tile {
	part: string;
	change: Change;
	order: number;
	from: { x: number; y: number; s: number };
	to: { x: number; y: number; s: number };
}
interface Cast {
	tiles: Tile[];
	names: { id: string; name: string; x: number; y: number; size: number }[];
	layers: { name: string; x: number; y: number; size: number }[];
	hits: Hit[];
	index: Map<string, number>;
}

function cast(atlas: Atlas, facts: Facts, width: Measure, room: Room): Cast {
	const byPath = new Map(facts.files.map((f) => [f.path, f]));
	const files = [...facts.files].sort((a, b) => a.path.localeCompare(b.path));
	// The field: squares as large as the room lets them be.
	const cell = Math.min(24, Math.sqrt((room.w * room.h * 0.8) / files.length));
	const across = Math.max(1, Math.floor(room.w / cell));
	const top = (room.h - Math.ceil(files.length / across) * cell) * 0.36;
	const field = new Map(
		files.map((f, i) => [f.path, { x: (i % across) * cell, y: top + Math.floor(i / across) * cell, s: cell * 0.78 }]),
	);

	// The map: the largest squares with which every layer still fits.
	const plan = (u: number): { cast: Cast; h: number } => {
		const text = Math.max(8.5, Math.min(14, u * 1.05));
		const side = room.w > 640 ? Math.max(...atlas.layers.map((l) => width(l.name, text, 500))) + 18 : 0;
		const out: Cast = { tiles: [], names: [], layers: [], hits: [], index: new Map() };
		let y = 0;
		for (const layer of atlas.layers) {
			const parts = atlas.parts.filter((p) => p.layer === layer.id);
			out.layers.push({ name: layer.name, x: 0, y: y + text / 2, size: text });
			if (!side) y += text + 5;
			let x = side;
			for (const part of parts) {
				const cols = Math.ceil(part.files.length / 5);
				const w = Math.max(cols * u, width(part.name, text, 640));
				if (x > side && x + w > room.w) {
					x = side;
					y += text + u * 5 + 11;
				}
				out.index.set(part.id, out.names.length);
				out.names.push({ id: part.id, name: part.name, x, y: y + text / 2, size: text });
				out.hits.push({ x, y, w, h: text + u * Math.min(5, part.files.length) + 6, part: part.id });
				const rank = { added: 0, modified: 1, same: 1, removed: 2 };
				[...part.files]
					.sort((a, b) => rank[byPath.get(a)!.change] - rank[byPath.get(b)!.change] || a.localeCompare(b))
					.forEach((path, n) => {
						const from = field.get(path)!;
						out.tiles.push({
							part: part.id,
							change: byPath.get(path)!.change,
							order: (from.x / room.w + from.y / room.h) / 2,
							from,
							to: { x: x + Math.floor(n / 5) * u, y: y + text + 5 + (n % 5) * u, s: u * 0.8 },
						});
					});
				x += w + Math.max(12, u * 2.4);
			}
			y += text + u * 5 + (side ? 20 : 13);
		}
		return { cast: out, h: y };
	};
	let u = 16;
	while (u > 2 && plan(u).h > room.h) u -= 0.5;
	return plan(u).cast;
}

function square(pen: Pen, tile: Tile, x: number, y: number, s: number, alpha: number): void {
	const { look } = pen;
	if (tile.change === "removed") pen.box(x + 0.5, y + 0.5, s - 1, s - 1, null, look.del, alpha, 1, false, s * 0.12);
	else pen.box(x, y, s, s, tile.change === "added" ? look.add : look.edge, null, alpha, 1, false, s * 0.12);
}

function opening(atlas: Atlas, facts: Facts, map: Cast): Shot {
	const n = (change: Change) => facts.files.filter((f) => f.change === change).length;
	const sum = (key: "add" | "del") => facts.files.reduce((t, f) => t + f[key], 0).toLocaleString("en-US");
	const said = [
		n("added") && `${n("added")} new`,
		n("removed") && `${n("removed")} gone`,
		n("modified") && `${n("modified")} changed`,
	]
		.filter(Boolean)
		.join(", ");
	return {
		title: atlas.title,
		line: `+${sum("add")} −${sum("del")} lines in ${facts.files.length} files. Each square is one.`,
		says: [{ at: 2.2, text: `${said}.` }],
		sources: [],
		seconds: 2.4 + reading(atlas.title, said),
		hits: [],
		draw(pen, t) {
			for (const tile of map.tiles) {
				const pop = settle(ramp(t, 0.2 + tile.order * 1.5, 0.4));
				const { x, y, s } = tile.from;
				square(pen, tile, x + (s * (1 - pop)) / 2, y + (s * (1 - pop)) / 2, s * pop, pop);
			}
		},
	};
}

/** The map with some of its parts lit, each by as much as `lit` says. */
function drawMap(pen: Pen, map: Cast, alpha: number, lit: (part: string) => number): void {
	for (const tile of map.tiles) square(pen, tile, tile.to.x, tile.to.y, tile.to.s, alpha * lit(tile.part));
	drawNames(pen, map, alpha, lit);
}
function drawNames(pen: Pen, map: Cast, alpha: number, lit: (part: string) => number): void {
	for (const l of map.layers) pen.text(l.name, l.x, l.y, l.size, pen.look.soft, alpha * 0.9, 500);
	for (const n of map.names) pen.text(n.name, n.x, n.y, n.size, pen.look.ink, alpha * lit(n.id), 640);
}

function grouping(film: Film, atlas: Atlas, map: Cast): Shot {
	const there = 0.3 + atlas.parts.length * 0.035 + 1.45;
	const turn = there + 1.7;
	const idea = new Set(film.parts);
	return {
		title: `${atlas.parts.length} parts, in ${atlas.layers.length} layers`,
		line: "The same files, by what they do.",
		says: [{ at: turn, text: film.idea }],
		sources: [],
		seconds: turn + reading(film.idea) + 0.8,
		hits: map.hits,
		draw(pen, t) {
			const lit = (part: string) => (idea.has(part) ? 1 : 1 - 0.78 * smooth(ramp(t, turn, 0.5)));
			for (const tile of map.tiles) {
				const go = swing(ramp(t, 0.3 + map.index.get(tile.part)! * 0.035, 1.4));
				const at = (key: "x" | "y" | "s") => tile.from[key] + (tile.to[key] - tile.from[key]) * go;
				square(pen, tile, at("x"), at("y"), at("s"), lit(tile.part));
			}
			drawNames(pen, map, smooth(ramp(t, there, 0.35)), lit);
		},
	};
}

function ending(film: Film, map: Cast): Shot {
	const at = (i: number) => 0.8 + i * 1.6;
	const last = at(film.look.length);
	return {
		title: "Where to look first",
		line: "Click a part to open it.",
		says: [],
		sources: [],
		seconds: last + reading(...film.look.map((l) => l.ask)) * 0.6 + 2,
		hits: map.hits,
		look: film.look,
		draw(pen, t) {
			const lit = (part: string) =>
				film.look.some((l) => l.part === part) ? 1 : 1 - 0.78 * smooth(ramp(t, 0.6, 0.5));
			drawMap(pen, map, smooth(ramp(t, 0, 0.4)), lit);
			film.look.forEach(({ part }, i) => {
				const hit = map.hits[map.index.get(part)!]!;
				const a = settle(ramp(t, at(i), 0.4));
				pen.box(Math.max(1, hit.x - 5), hit.y - 4, hit.w + 10, hit.h + 6, null, pen.look.way, a, 1.6);
				pen.dot(hit.x + hit.w + 5, hit.y - 4, 9 * a, pen.look.way, 1);
				pen.c.textAlign = "center";
				pen.text(String(i + 1), hit.x + hit.w + 5, hit.y - 3.5, 11, pen.look.sheet, ramp(a, 0.6, 0.4), 700);
				pen.c.textAlign = "left";
			});
		},
	};
}

// ── The scenes that are written ────────────────────────────────────────────────────────────────

type Draws = {
	[K in Scene["kind"]]: (scene: Extract<Scene, { kind: K }>, look: Look, width: Measure, room: Room) => Picture;
};

const draws: Draws = {
	search(scene, _look, width, room) {
		const wide = room.w > 620;
		const pad = 12;
		const cellW = Math.max(
			110,
			...scene.rows.flatMap((r) => r.cells.map((c) => width(c || "nothing here", 14, 400, Boolean(c)) + pad * 2)),
		);
		const chipW = width(scene.start, 15, 400, true) + 26;
		const left = wide ? chipW + 56 : 0;
		const top = (wide ? 0 : 74) + 24;
		const rowH = 86;
		const cellAt = (row: number, col: number) => ({
			x: left + 16 + col * (cellW + 18),
			y: top + 30 + row * (rowH + 12),
		});
		const gridW = scene.columns.length * (cellW + 18) + 14;
		const chip = wide ? { x: 0, y: cellAt(0, 0).y } : { x: 0, y: 0 };
		const start = wide ? { x: chipW, y: chip.y + 21 } : { x: 24, y: 42 };
		// Each stop waits until what is said there has been read.
		let clock = 1.9;
		const stops = scene.hops.map((hop) => {
			const at = clock;
			clock += hop.say ? Math.max(1.3, reading(hop.say)) : 1.15;
			return { ...hop, at, ...cellAt(hop.row, hop.col), hit: scene.rows[hop.row]!.cells[hop.col] !== "" };
		});
		return {
			w: left + gridW,
			h: top + scene.rows.length * (rowH + 12),
			seconds: clock,
			says: stops.flatMap((s) => (s.say ? [{ at: s.at, text: s.say }] : [])),
			draw(pen, t) {
				const { look } = pen;
				const a = smooth(ramp(t, 0.4, 0.4));
				pen.box(chip.x, chip.y, chipW, 42, look.card, look.edge, a);
				pen.text(scene.start, chip.x + 13, chip.y + 22, 15, look.ink, a, 400, true);
				scene.columns.forEach((name, col) => pen.text(name, cellAt(0, col).x, top - 12, 13, look.soft, a, 600));
				scene.rows.forEach((row, r) => {
					const y = top + r * (rowH + 12);
					pen.box(left, y, gridW, rowH, look.sheet, look.rule, a);
					pen.text(row.name, left + 16, y + 16, 13, look.soft, a, 500);
					row.cells.forEach((cell, col) => {
						const at = cellAt(r, col);
						const seen = Math.max(
							0,
							...stops.filter((s) => s.row === r && s.col === col).map((s) => ramp(t, s.at, 0.15)),
						);
						const color = seen > 0 ? (cell ? look.way : look.del) : look.rule;
						pen.box(at.x, at.y, cellW, 42, look.card, color, a, 1 + 0.8 * seen);
						if (cell) pen.text(cell, at.x + pad, at.y + 22, 14, look.ink, a, 400, true);
						else pen.text("nothing here", at.x + pad, at.y + 22, 14, look.del, a * seen);
					});
				});
				let x = start.x;
				let y = start.y;
				for (const s of stops) {
					const go = swing(ramp(t, s.at - 0.48, 0.48));
					x += (s.x - x) * go;
					y += (s.y + 21 - y) * go;
				}
				pen.seeker(x, y, smooth(ramp(t, 1, 0.3)));
			},
		};
	},

	words(scene, _look, width, room) {
		let size = 34;
		const long = () =>
			scene.words.reduce(
				(n, w) => n + Math.max(width(w.text, size, 400, true), w.means ? width(w.means, 12) + 10 : 0),
				0,
			);
		while (size > 15 && long() > room.w) size--;
		let x = 0;
		const words = scene.words.map((w) => {
			const real = width(w.text, size, 400, true);
			const at = { ...w, x, w: real };
			x += Math.max(real, w.means ? width(w.means, 12) + 10 : 0);
			return at;
		});
		const key = words.filter((w) => w.key);
		const from = key[0]?.x ?? 0;
		const to = key.length ? key.at(-1)!.x + key.at(-1)!.w : x;
		const boxW = Math.min(420, Math.max(...scene.stops.map((s) => width(s.name, 15, 640) + width(s.does, 14) + 64)));
		const mid = Math.max(6, Math.min((from + to) / 2, room.w - boxW));
		const y0 = size + 38;
		const each = 0.5;
		const down = 0.8 + words.length * each + 0.9;
		const stopAt = (i: number) => down + 0.7 + i * 1.1;
		const stopY = (i: number) => y0 + 24 + i * 58;
		return {
			w: Math.max(x, mid + boxW),
			h: stopY(scene.stops.length),
			seconds: stopAt(scene.stops.length - 1) + 1.2,
			draw(pen, t) {
				const { look } = pen;
				words.forEach((w, i) => {
					const a = smooth(ramp(t, 0.6 + i * each, 0.3));
					const color = w.key ? look.way : look.ink;
					pen.text(
						w.text,
						w.x,
						size / 2 + 7 * (1 - settle(ramp(t, 0.6 + i * each, 0.5))),
						size,
						color,
						a,
						400,
						true,
					);
					if (!w.means) return;
					pen.line(
						[
							[w.x + 2, size + 8],
							[w.x + 2 + (w.w - 6) * settle(ramp(t, 0.6 + i * each, 0.5)), size + 8],
						],
						w.key ? look.way : look.edge,
						a,
					);
					pen.text(w.means, w.x + 2, size + 21, 12, look.soft, a);
				});
				const open = settle(ramp(t, down - 0.5, 0.5));
				pen.line(
					[
						[mid + (from - mid) * open, y0],
						[mid + (to - mid) * open, y0],
					],
					look.way,
					open * 0.8,
				);
				const end = stopY(scene.stops.length - 1) + 21;
				pen.line(
					[
						[mid, y0],
						[mid, y0 + (end - y0) * swing(ramp(t, down - 0.3, 0.7))],
					],
					look.way,
					open * 0.6,
				);
				scene.stops.forEach((s, i) => {
					const a = smooth(ramp(t, stopAt(i), 0.3));
					pen.box(mid, stopY(i), boxW, 42, look.card, i === 0 ? look.way : look.edge, a, i === 0 ? 1.4 : 1);
					pen.text(s.name, mid + 20, stopY(i) + 22, 15, look.ink, a, 640);
					pen.text(s.does, mid + 32 + width(s.name, 15, 640), stopY(i) + 22, 14, look.soft, a);
				});
				let y = y0;
				scene.stops.forEach((_, i) => (y += (stopY(i) + 21 - y) * swing(ramp(t, stopAt(i) - 0.42, 0.42))));
				pen.seeker(mid, y, smooth(ramp(t, down - 0.2, 0.3)));
			},
		};
	},

	path(scene, _look, width, room) {
		const wide = room.w > 560;
		const nameW = Math.max(...scene.stops.map((s) => width(s.name, 15, 640)));
		const doesW = Math.max(...scene.stops.map((s) => width(s.does, 14)));
		const w = wide ? nameW + doesW + 62 : Math.max(nameW, doesW) + 40;
		const h = wide ? 42 : 56;
		const y = (i: number) => i * (h + 16);
		let clock = 1.1;
		const at = scene.stops.map((s) => {
			const now = clock;
			clock += Math.max(1, reading(s.does) * 0.75);
			return now;
		});
		return {
			w: w + 26,
			h: y(scene.stops.length),
			seconds: clock,
			draw(pen, t) {
				const { look } = pen;
				const a0 = smooth(ramp(t, 0.3, 0.4));
				pen.line(
					[
						[12, h / 2],
						[12, y(scene.stops.length - 1) + h / 2],
					],
					look.rule,
					a0,
				);
				scene.stops.forEach((s, i) => {
					const on = smooth(ramp(t, at[i]!, 0.3));
					const gone = s.change === "removed";
					const color = gone ? look.del : s.change === "added" ? look.add : look.edge;
					pen.box(
						26,
						y(i),
						w,
						h,
						gone ? null : look.card,
						on > 0 ? color : look.rule,
						a0 * (0.35 + 0.65 * on),
						1 + 0.5 * on,
						gone,
					);
					pen.text(
						s.name,
						42,
						y(i) + (wide ? h / 2 + 1 : 18),
						15,
						gone ? look.soft : look.ink,
						a0 * (0.35 + 0.65 * on),
						640,
					);
					pen.text(s.does, wide ? 42 + nameW + 18 : 42, y(i) + (wide ? h / 2 + 1 : 38), 14, look.soft, a0 * on);
				});
				let spot = h / 2;
				let side = 12;
				scene.stops.forEach((s, i) => {
					const go = swing(ramp(t, at[i]! - 0.4, 0.4));
					spot += (y(i) + h / 2 - spot) * go;
					// It keeps clear of a step that is no longer taken.
					side += ((s.change === "removed" ? 3 : 12) - side) * go;
				});
				pen.seeker(side, spot, a0);
			},
		};
	},

	become(scene, _look, width, room) {
		const size = Math.min(15, room.w / 34);
		const w0 = Math.max(...scene.from.map((f) => width(f.name, size, 400, true))) + 26;
		const w1 = Math.max(...scene.to.map((n) => width(n, size, 400, true))) + 26;
		const gap = Math.max(60, Math.min(260, room.w - w0 - w1));
		const step = 54;
		const tall = scene.from.length * step - 12;
		// Each new one stands level with the middle of what goes into it.
		const level = scene.to.map((_, i) => {
			const mine = scene.from.flatMap((f, n) => (f.into === i ? [n * step] : []));
			return mine.length ? mine.reduce((a, b) => a + b, 0) / mine.length : i * step;
		});
		for (let i = 1; i < level.length; i++) level[i] = Math.max(level[i]!, level[i - 1]! + step);
		const at = (n: number) => 1.3 + n * 0.3;
		const done = at(scene.from.length) + 1.5;
		return {
			w: w0 + gap + w1,
			h: Math.max(tall, level.at(-1)! + 42),
			seconds: done,
			draw(pen, t) {
				const { look } = pen;
				const a = smooth(ramp(t, 0.3, 0.4));
				scene.from.forEach((f, n) => {
					const left = smooth(ramp(t, at(n), 0.4));
					pen.box(0, n * step, w0, 42, look.card, left > 0.5 ? look.del : look.edge, a, 1, left > 0.5);
					pen.text(f.name, 13, n * step + 22, size, look.ink, a * (1 - 0.45 * left), 400, true);
					for (let k = 0; k < 5; k++) {
						const raw = ramp(t, at(n) + k * 0.12, 1.1);
						const go = swing(raw);
						const there = smooth(clamp(raw * 6)) * (1 - smooth(clamp(raw * 6 - 5)));
						pen.dot(
							w0 + 7 + (gap - 14) * go,
							n * step + 21 + (level[f.into]! - n * step) * go,
							3.2,
							go > 0.5 ? look.add : look.soft,
							a * there,
						);
					}
				});
				scene.to.forEach((name, i) => {
					const last = Math.max(0, ...scene.from.flatMap((f, n) => (f.into === i ? [at(n) + 0.9] : [])));
					const full = smooth(ramp(t, last, 0.4));
					pen.box(w0 + gap, level[i]!, w1, 42, look.card, full > 0.5 ? look.add : look.edge, a, 1 + 0.5 * full);
					pen.text(name, w0 + gap + 13, level[i]! + 22, size, look.ink, a, 400, true);
				});
			},
		};
	},
};
