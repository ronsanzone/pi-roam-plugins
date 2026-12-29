import type { Atlas, Part } from "../../model/types.ts";

/** A part's place on its layer's plate, from the plate's centre. */
export interface Box {
	layer: number;
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Plan {
	boxes: Map<string, Box>;
	/** The plates, each from its centre; `y` is the centre when they lie flat below one another. */
	plates: { y: number; w: number; h: number }[];
	/** Where along a part's width each link leaves and lands, 0 to 1. */
	ports: { from: number; to: number }[];
	/** Where a link that passes other rows goes through them: between the cards, not behind. */
	gates: { layer: number; x: number; top: number; bottom: number }[][];
}

/** A card, and what each symbol on it adds. */
const CARD = { w: 232, h: 62, row: 17 };
/** An opened card has room for its symbols, about three to a row. */
const OPEN = { w: 330, h: 88, row: 24, rows: 6 };
const GAP = { x: 26, y: 30 };
const PLATE = { side: 26, top: 40, bottom: 26, between: 40 };
/** With the layers' words beside the cards instead of above them: their room, and the plates lower and closer. */
const BESIDE = { head: 216, top: 22, bottom: 24, between: 26 };

/** How the map lies in the room there is: cards to a row, and whether the layers' words stand beside them. */
export interface Lie {
	columns: number;
	beside: boolean;
	/** In a narrow room the cards are too, so that all on them is drawn larger. */
	narrow?: boolean;
}

export function plan(
	atlas: Atlas,
	opened: string | undefined,
	symbols: number,
	{ columns, beside, narrow }: Lie,
): Plan {
	const wide = narrow ? 184 : CARD.w;
	const { top: above, bottom: below, between } = beside ? BESIDE : PLATE;
	const head = beside ? BESIDE.head : 0;
	const rows = order(atlas, columns);
	const open = { w: OPEN.w, h: OPEN.h + OPEN.row * Math.min(OPEN.rows, Math.ceil(symbols / 2.4)) };
	const size = (p: Part) =>
		p.id === opened ? open : { w: wide, h: CARD.h + CARD.row * (p.show.length + (p.name.length > wide / 9 ? 1 : 0)) };
	const boxes = new Map<string, Box>();
	const lanes: Lane[] = [];
	const plates: Plan["plates"] = [];
	const widest =
		Math.max(
			wide * Math.min(3, columns),
			...rows.flat().map((row) => row.reduce((n, p) => n + size(p).w + GAP.x, -GAP.x)),
		) +
		PLATE.side * 2 +
		head;
	let top = 0;
	rows.forEach((lines, layer) => {
		const heights = lines.map((row) => Math.max(...row.map((p) => size(p).h)));
		const h = above + heights.reduce((n, x) => n + x + GAP.y, -GAP.y) + below;
		let y = -h / 2 + above;
		lines.forEach((row, i) => {
			const left = (head - row.reduce((n, p) => n + size(p).w + GAP.x, -GAP.x)) / 2;
			let x = left;
			for (const part of row) {
				const { w } = size(part);
				boxes.set(part.id, { layer, x, y, w, h: heights[i]! });
				x += w + GAP.x;
			}
			const right = x - GAP.x;
			lanes.push({
				layer,
				top: y,
				bottom: y + heights[i]!,
				gaps: [left - GAP.x, ...row.slice(1).map((p) => boxes.get(p.id)!.x - GAP.x / 2), right + GAP.x],
			});
			y += heights[i]! + GAP.y;
		});
		plates.push({ y: top + h / 2, w: widest, h });
		top += h + between;
	});
	const middle = (top - between) / 2;
	for (const plate of plates) plate.y -= middle;
	const ends = ports(atlas, boxes);
	return { boxes, plates, ports: ends, gates: gates(atlas, boxes, lanes, ends) };
}

interface Lane {
	layer: number;
	top: number;
	bottom: number;
	gaps: number[];
}

function gates(atlas: Atlas, boxes: Map<string, Box>, lanes: Lane[], ends: Plan["ports"]): Plan["gates"] {
	const laneOf = (box: Box) =>
		lanes.findIndex((l) => l.layer === box.layer && box.y >= l.top - 1 && box.y + box.h <= l.bottom + 1);
	const taken = new Map<string, number>();
	return atlas.links.map((link, i) => {
		const from = boxes.get(link.from)!;
		const to = boxes.get(link.to)!;
		const [a, b] = [laneOf(from), laneOf(to)];
		const x0 = from.x + from.w * ends[i]!.from;
		const x1 = to.x + to.w * ends[i]!.to;
		const out: Plan["gates"][number] = [];
		const way = Math.sign(b - a);
		let x = x0;
		for (let n = a + way; way && n !== b; n += way) {
			const lane = lanes[n]!;
			const straight = x + (x1 - x) / Math.abs(b - n + way);
			const gap = lane.gaps.reduce((best, g) => (Math.abs(g - straight) < Math.abs(best - straight) ? g : best));
			// Those who share a gap go through side by side.
			const key = `${n}:${gap}`;
			const count = taken.get(key) ?? 0;
			taken.set(key, count + 1);
			x = gap + (count % 2 ? -1 : 1) * Math.ceil(count / 2) * 5;
			out.push({ layer: lane.layer, x, top: lane.top, bottom: lane.bottom });
		}
		return out;
	});
}

/** What lets the whole map be drawn largest in this much room. In a narrow one it is read from top to bottom instead. */
export function bestLie(atlas: Atlas, width: number, height: number): Lie {
	if (width < 520) return { columns: 2, beside: false, narrow: true };
	const scale = (lie: Lie) => {
		const { plates } = plan(atlas, undefined, 0, lie);
		const [first, last] = [plates[0]!, plates.at(-1)!];
		return Math.min(width / first.w, height / (last.y + last.h / 2 - first.y + first.h / 2), 1);
	};
	const lies = [5, 4, 3, 2].flatMap((columns) => [true, false].map((beside) => ({ columns, beside })));
	return lies.reduce((best, lie) => (scale(lie) > scale(best) * 1.05 ? lie : best));
}

/** Each layer's parts in rows of at most `columns`, near what they are linked to: a few sweeps down and up. */
function order(atlas: Atlas, columns: number): Part[][][] {
	const layers = atlas.layers.map((l) => atlas.parts.filter((p) => p.layer === l.id));
	const at = new Map<string, number>();
	const place = (parts: Part[]) => parts.forEach((p, i) => at.set(p.id, (i + 0.5) / parts.length));
	layers.forEach(place);
	const near = new Map<string, string[]>(atlas.parts.map((p) => [p.id, []]));
	for (const { from, to } of atlas.links) {
		near.get(from)?.push(to);
		near.get(to)?.push(from);
	}
	for (let sweep = 0; sweep < 6; sweep++) {
		for (const parts of sweep % 2 ? layers.toReversed() : layers) {
			const pull = new Map(
				parts.map((p) => {
					const others = near.get(p.id)!.filter((id) => !parts.some((q) => q.id === id));
					return [
						p.id,
						others.length ? others.reduce((n, id) => n + at.get(id)!, 0) / others.length : at.get(p.id)!,
					];
				}),
			);
			parts.sort((a, b) => pull.get(a.id)! - pull.get(b.id)!);
			place(parts);
		}
	}
	return layers.map((parts) => {
		const count = Math.ceil(parts.length / columns);
		const rows: Part[][] = Array.from({ length: count }, () => []);
		// Alternate between the rows, so that neighbours stay near their column.
		parts.forEach((p, i) => rows[i % count]!.push(p));
		return rows;
	});
}

function ports(atlas: Atlas, boxes: Map<string, Box>): Plan["ports"] {
	const out = atlas.links.map(() => ({ from: 0.5, to: 0.5 }));
	const centre = (id: string) => boxes.get(id)!.x + boxes.get(id)!.w / 2;
	for (const part of atlas.parts) {
		for (const end of ["from", "to"] as const) {
			const other = end === "from" ? "to" : "from";
			const mine = atlas.links.map((link, i) => ({ link, i })).filter(({ link }) => link[end] === part.id);
			mine.sort((a, b) => centre(a.link[other]) - centre(b.link[other]));
			mine.forEach(({ i }, n) => {
				out[i]![end] = (n + 1) / (mine.length + 1);
			});
		}
	}
	return out;
}
