import type { Link } from "../../model/types.ts";
import type { Box, Plan } from "./layout.ts";

const still = matchMedia("(prefers-reduced-motion: reduce)");

interface Camera {
	x: number;
	y: number;
	k: number;
}
type Point = [number, number];
/** A step on the map: the how-manieth on its part, and which step leads to it. */
interface Stop {
	part: string;
	slot: number;
	from: number;
}

/**
 * Where everything is, and the easing between where it was and where it should be. One loop moves the camera, the
 * plates, the cards and the links together; React only makes the elements.
 */
export class Scene {
	/** A plate is two elements, its ground under the links and its cards over them; a link its line and what you point at. */
	readonly plates = new Map<number, (HTMLElement | null)[]>();
	readonly cards = new Map<string, HTMLElement>();
	readonly links = new Map<number, (SVGPathElement | null)[]>();
	readonly labels = new Map<number, HTMLElement>();
	readonly stops = new Map<number, HTMLElement>();
	readonly legs = new Map<number, SVGPathElement>();
	root: HTMLElement | null = null;

	private camera: Camera = { x: 0, y: 0, k: 0.8 };
	private goal: Camera = { ...this.camera };
	private boxes = new Map<string, Box>();
	private plateNow: Plan["plates"] = [];
	private plan: Plan = { boxes: new Map(), plates: [], ports: [], gates: [] };
	private linkList: Link[] = [];
	private path: Stop[] = [];
	private frame = 0;
	private last = 0;
	private size = { w: 1, h: 1 };
	/** What the camera keeps in view until a person moves it. */
	private subject: string[] | null = null;
	/** Room at the bottom that something else covers. */
	private under = 0;
	private lod = "";

	setPlan(plan: Plan, links: Link[]): void {
		this.plan = plan;
		this.linkList = links;
		for (const [id, box] of plan.boxes) {
			// A new card grows out of its own middle.
			if (!this.boxes.has(id))
				this.boxes.set(id, {
					...box,
					x: box.x + box.w * 0.1,
					y: box.y + box.h * 0.1,
					w: box.w * 0.8,
					h: box.h * 0.8,
				});
			else this.boxes.get(id)!.layer = box.layer;
		}
		for (const id of this.boxes.keys()) if (!plan.boxes.has(id)) this.boxes.delete(id);
		this.plateNow = plan.plates.map((p, i) => this.plateNow[i] ?? { ...p });
		this.aim();
	}
	setPath(path: Stop[]): void {
		this.path = path;
		this.wake();
	}
	resize(w: number, h: number): void {
		// Hidden: keep what was.
		if (w === 0) return;
		const first = this.size.w === 1;
		this.size = { w, h };
		this.aim();
		if (first) this.camera = { ...this.goal };
	}
	/** Look at these parts, or at everything. */
	look(parts: string[], under: number): void {
		this.under = under;
		this.subject = parts;
		this.aim();
	}
	pan(dx: number, dy: number): void {
		this.subject = null;
		this.goal.x -= dx / this.goal.k;
		this.goal.y -= dy / this.goal.k;
		this.camera.x -= dx / this.camera.k;
		this.camera.y -= dy / this.camera.k;
		this.wake();
	}
	zoom(factor: number, px: number, py: number): void {
		this.subject = null;
		const k = Math.min(5, Math.max(0.25, this.goal.k * factor));
		const [cx, cy] = [px - this.size.w / 2, py - this.size.h / 2];
		this.goal.x += cx / this.goal.k - cx / k;
		this.goal.y += cy / this.goal.k - cy / k;
		this.goal.k = k;
		this.wake();
	}

	/** Put the goal where the subject fills the view, from where things will be, not where they are. */
	private aim(): void {
		if (this.subject && this.plan.plates.length) {
			const points: Point[] = [];
			if (this.subject.length) {
				for (const id of this.subject) {
					const box = this.plan.boxes.get(id);
					if (box) points.push(...corners(box).map(([x, y]) => this.world(box.layer, x, y, this.plan.plates)));
				}
			} else {
				this.plan.plates.forEach((p, i) => {
					for (const [x, y] of corners({ x: -p.w / 2, y: -p.h / 2, w: p.w, h: p.h }))
						points.push(this.world(i, x, y, this.plan.plates));
				});
			}
			if (points.length) {
				const xs = points.map((p) => p[0]);
				const ys = points.map((p) => p[1]);
				const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
				const side = this.subject.length ? 44 : this.size.w < 520 ? 12 : 26;
				// Where nothing stands over the map it begins at the top.
				const clear = this.size.w < 700 ? 14 : 58;
				const [top, bottom] = [this.subject.length ? 62 : clear, 22 + this.under];
				const [wide, high] = [(this.size.w - side * 2) / (r - l), (this.size.h - top - bottom) / (b - t)];
				const k = Math.max(0.2, Math.min(wide, high, this.subject.length === 1 ? 1.36 : 1.2));
				// Too small to read whole: as wide as there is room, from its top.
				if (!this.subject.length && high < 0.55 && wide > high) {
					const k = Math.min(wide, 1);
					Object.assign(this.goal, { x: (l + r) / 2, y: t + (this.size.h / 2 - top) / k, k });
				} else Object.assign(this.goal, { x: (l + r) / 2, y: (t + b) / 2 - (top - bottom) / 2 / k, k });
			}
		}
		this.wake();
	}

	/** A point on a plate, before the camera. */
	private world(layer: number, x: number, y: number, plates: Plan["plates"]): Point {
		return [x, y + (plates[layer]?.y ?? 0)];
	}
	private screen(layer: number, x: number, y: number): Point {
		const [wx, wy] = this.world(layer, x, y, this.plateNow);
		return [
			(wx - this.camera.x) * this.camera.k + this.size.w / 2,
			(wy - this.camera.y) * this.camera.k + this.size.h / 2,
		];
	}

	private wake(): void {
		if (this.frame) return;
		this.last = performance.now();
		this.frame = requestAnimationFrame(this.tick);
	}
	private tick = (now: number): void => {
		this.frame = 0;
		const ease = still.matches ? 1 : 1 - Math.exp(-(Math.min(now - this.last, 50) || 16) / 105);
		this.last = now;
		let moving = 0;
		const toward = <T extends object>(from: T, to: T, keys: (keyof T)[], scale: number) => {
			for (const key of keys) {
				const gap = (to[key] as number) - (from[key] as number);
				moving = Math.max(moving, Math.abs(gap) * scale);
				(from[key] as number) =
					Math.abs(gap) * scale < 0.05 ? (to[key] as number) : (from[key] as number) + gap * ease;
			}
		};
		toward(this.camera, this.goal, ["x", "y"], 1);
		toward(this.camera, this.goal, ["k"], 400);
		for (const [id, box] of this.boxes) toward(box, this.plan.boxes.get(id)!, ["x", "y", "w", "h"], 1);
		this.plateNow.forEach((plate, i) => toward(plate, this.plan.plates[i]!, ["y", "w", "h"], 1));
		this.paint();
		if (moving > 0.05) this.wake();
	};

	paint(): void {
		const mids: { label: HTMLElement; mid: Point }[] = [];
		const { k } = this.camera;
		const lod = k < 0.62 ? "far" : k < 1.25 ? "mid" : "near";
		this.root?.style.setProperty("--k", Math.min(1, Math.max(0.35, k)).toFixed(2));
		if (lod !== this.lod && this.root) this.root.dataset.lod = this.lod = lod;
		this.plateNow.forEach((plate, i) => {
			const [x, y] = this.screen(i, 0, 0);
			for (const el of this.plates.get(i) ?? [])
				if (el) el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${k.toFixed(4)})`;
			const ground = this.plates.get(i)?.[0]?.firstElementChild as HTMLElement | undefined;
			if (ground)
				Object.assign(ground.style, {
					width: `${plate.w}px`,
					height: `${plate.h}px`,
					left: `${-plate.w / 2}px`,
					top: `${-plate.h / 2}px`,
				});
		});
		for (const [id, box] of this.boxes) {
			const el = this.cards.get(id);
			if (el)
				Object.assign(el.style, {
					left: `${box.x}px`,
					top: `${box.y}px`,
					width: `${box.w}px`,
					height: `${box.h}px`,
				});
		}
		this.linkList.forEach((link, i) => {
			const from = this.boxes.get(link.from);
			const to = this.boxes.get(link.to);
			const port = this.plan.ports[i];
			if (!from || !to || !port) return;
			const { d, mid } = this.curve(from, to, port, this.plan.gates[i]!);
			for (const el of this.links.get(i) ?? []) el?.setAttribute("d", d);
			const label = this.labels.get(i);
			if (label) mids.push({ label, mid });
		});
		placeLabels(mids);
		this.paintPath();
	}

	private curve(
		from: Box,
		to: Box,
		port: { from: number; to: number },
		gates: Plan["gates"][number],
	): { d: string; mid: Point } {
		const f = (n: number) => n.toFixed(1);
		if (from.layer === to.layer && Math.abs(from.y - to.y) < 40) {
			// Neighbours: a low arc below both.
			const p = this.screen(from.layer, from.x + from.w * port.from, from.y + from.h);
			const q = this.screen(to.layer, to.x + to.w * port.to, to.y + to.h + 3);
			const drop = 26 * this.camera.k + Math.abs(q[0] - p[0]) * 0.05;
			return {
				d: `M${f(p[0])},${f(p[1])}C${f(p[0])},${f(p[1] + drop)} ${f(q[0])},${f(q[1] + drop)} ${f(q[0])},${f(q[1])}`,
				mid: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + drop * 0.75],
			};
		}
		const down = from.layer < to.layer || (from.layer === to.layer && from.y < to.y);
		const points: Point[] = [this.screen(from.layer, from.x + from.w * port.from, down ? from.y + from.h : from.y)];
		for (const gate of gates) {
			// Down the gap's length.
			const ends = [gate.top, gate.bottom].map((y) => this.screen(gate.layer, gate.x, y));
			points.push(...(down ? ends : ends.toReversed()));
		}
		points.push(this.screen(to.layer, to.x + to.w * port.to, down ? to.y - 3 : to.y + to.h + 3));
		let d = `M${f(points[0]![0])},${f(points[0]![1])}`;
		// Curves between the rows, straight through them.
		for (let i = 1; i < points.length; i++) {
			const [p, q] = [points[i - 1]!, points[i]!];
			if (i % 2 === 0) d += `L${f(q[0])},${f(q[1])}`;
			else {
				const reach = (q[1] - p[1]) * 0.5;
				d += `C${f(p[0])},${f(p[1] + reach)} ${f(q[0])},${f(q[1] - reach)} ${f(q[0])},${f(q[1])}`;
			}
		}
		const [p, q] = [points[0]!, points[1]!];
		return { d, mid: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] };
	}

	/** The flow being walked: its stops sit on the top edge of their parts, and a line joins them. */
	private paintPath(): void {
		const points: Point[] = [];
		this.path.forEach(({ part, slot }, i) => {
			const box = this.boxes.get(part);
			if (!box) return;
			const point = this.screen(
				box.layer,
				box.x + 16 + slot * Math.max(25, 25 / this.camera.k),
				box.y - 5 / this.camera.k,
			);
			points.push(point);
			const el = this.stops.get(i);
			if (el)
				el.style.transform = `translate(${point[0].toFixed(1)}px,${point[1].toFixed(1)}px) translate(-50%,-50%)`;
		});
		this.path.forEach(({ from }, i) => {
			const [p, q] = [points[from], points[i]];
			if (!p || !q) return void this.legs.get(i)?.setAttribute("d", "");
			const lift = Math.min(46, 10 + Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.12);
			// Out over the top of one card and in from above the next, or up along the way when that is higher.
			const c = q[1] > p[1] + 30 ? [q[0], (p[1] + q[1]) / 2] : [q[0], q[1] - lift];
			this.legs
				.get(i)
				?.setAttribute(
					"d",
					`M${p.map((n) => n.toFixed(1))}C${p[0].toFixed(1)},${(p[1] - lift).toFixed(1)} ${c.map((n) => n!.toFixed(1))} ${q.map((n) => n.toFixed(1))}`,
				);
		});
	}
}

/** Each at the middle of its link; of those that show, one that would cover another goes to the nearest free height. */
function placeLabels(mids: { label: HTMLElement; mid: Point }[]): void {
	const HIGH = 25;
	const placed: { x: number; y: number; w: number }[] = [];
	const shown = mids
		.filter(({ label }) => label.dataset.show !== undefined)
		.map((m) => ({ ...m, w: m.label.offsetWidth + 6 }));
	const at = new Map(mids.map(({ label, mid }) => [label, mid]));
	for (const { label, mid, w } of shown.sort((a, b) => a.mid[1] - b.mid[1])) {
		const free = (y: number) =>
			placed.every((p) => Math.abs(p.y - y) >= HIGH || Math.abs(p.x - mid[0]) >= (p.w + w) / 2);
		const y = [0, 1, -1, 2, -2, 3, -3].map((n) => mid[1] + n * HIGH).find(free) ?? mid[1];
		placed.push({ x: mid[0], y, w });
		at.set(label, [mid[0], y]);
	}
	for (const [label, [x, y]] of at)
		label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
}

const corners = (b: { x: number; y: number; w: number; h: number }): Point[] => [
	[b.x, b.y],
	[b.x + b.w, b.y],
	[b.x, b.y + b.h],
	[b.x + b.w, b.y + b.h],
];
