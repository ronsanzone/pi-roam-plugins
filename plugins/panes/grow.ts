// The zoom's movement. The browser's own (a view transition, travel.ts) takes a picture of the page before and after, and
// nothing moves until a long diff is laid out anew and drawn into the second one. Here an empty sheet and what the pane
// shows set off in the next frame, moved by the graphics side alone, which goes on while the page is busy; Pi's change
// and the layout come under way, and the pane as it will be goes on from there at the same point in time.
import { type Movement, setMoving } from "./travel.ts";

const TIME = { duration: 320, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "both" } as const;
/** The icons' distance from the edge where nothing else is in their row (panes.css). */
const EDGE = 20;
/** So much earlier the page cuts off, in ms, about what it trails by. */
const AHEAD = 24;
const root = document.documentElement;

type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
const boxOf = (element: Element): Box => {
	const { x, y, width: w, height: h } = element.getBoundingClientRect();
	return { x, y, w, h };
};
/** Exact: a width that differs by a hair has all in it laid out anew. */
const px = (n: number) => `${n}px`;
const by = (x: number, y: number) => `translate(${px(x)}, ${px(y)})`;

type Parts = {
	/** The pane with its tabs, which may stand in the window's top row, over it. */
	readonly all: Box;
	readonly group: Box;
	readonly tabs: number;
	readonly controls: Box | undefined;
};
const tabsOf = (group: Element) => group.querySelector<HTMLElement>(":scope > [data-pane-tabs]");
const bodyOf = (group: Element) => group.querySelector<HTMLElement>(":scope > [data-pane-body]");
const controlsOf = (group: Element) => group.querySelector<HTMLElement>("[data-panes-controls]");

function partsOf(group: HTMLElement): Parts {
	const own = boxOf(group);
	const tabs = tabsOf(group);
	const at = tabs === null ? own : boxOf(tabs);
	const controls = controlsOf(group);
	return {
		all: { ...own, y: Math.min(own.y, at.y), h: own.y + own.h - Math.min(own.y, at.y) },
		group: own,
		tabs: tabs === null ? 0 : at.h,
		controls: controls === null ? undefined : boxOf(controls),
	};
}

/** How far from the edge a pane's icons stood before its zoom: on the way back they set off before that is known anew. */
const edges = new WeakMap<Element, number>();
const right = ({ x, w }: Box) => x + w;
const iconsAt = (parts: Parts, edge: number): Box | undefined =>
	parts.controls && { ...parts.controls, x: right(parts.all) - edge - parts.controls.w };

/**
 * Whether a pane is zoomed, said on the page: what lies around the panes leaves by it (panes.css). A pane still growing
 * says so once it is at rest.
 */
export function markZoom(): void {
	const zoomed = document.querySelector('[data-coding-app="desktop"] [data-pane-group][data-zoomed]');
	if (zoomed?.hasAttribute("data-panes-growing")) return;
	if (root.hasAttribute("data-panes-zoomed") !== (zoomed !== null))
		root.toggleAttribute("data-panes-zoomed", zoomed !== null);
}

/** What stood beside the panes as the last one set off to grow over it. */
let beside:
	| { readonly app: Box; readonly start: number; readonly sides: readonly (readonly [HTMLElement, Box])[] }
	| undefined;
const appOf = (group: Element) => boxOf(group.closest("[data-coding-app]") ?? root);

/**
 * Has the sidebar stand where it stood, and the panes keep off it, with what holds the panes as wide as without it: Pi
 * makes that a container, and all in it is styled anew when it gets narrower. The answer leaves both to Pi, once the
 * pane is at rest.
 */
function besideAgain(group: HTMLElement): () => void {
	const layout = group.closest<HTMLElement>("[data-pane-layout]");
	const app = appOf(group);
	if (beside === undefined || layout === null || app.w !== beside.app.w || app.h !== beside.app.h) return () => {};
	const undo = beside.sides.map(([side, box]) => styled(side, placed(box)));
	undo.push(styled(layout, { "margin-inline-start": px(beside.start) }));
	return () => {
		for (const each of undo) each();
	};
}

/** Two frames: the first has the movement begin, by the second the graphics side has it. */
const twoFrames = () =>
	new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))));

/**
 * What lies around a pane that grows, kept where it is until the pane has covered it: Pi takes the other panes away, and
 * the sidebar goes (panes.css).
 */
function around(group: HTMLElement): () => () => void {
	const layout = group.closest<HTMLElement>("[data-pane-layout]");
	const sides = [...document.querySelectorAll<HTMLElement>("[data-coding-sidebar], [data-coding-splitter]")];
	const app = appOf(group);
	beside = {
		app,
		start: layout === null ? 0 : boxOf(layout).x - app.x,
		sides: sides.map((side) => [side, boxOf(side)] as const).filter(([, { w }]) => w > 0),
	};
	// Every part one sees is held by itself: Pi hides each cell a stack has too, and puts tabs that stand in the window's
	// top row under it.
	const cells = new Set<HTMLElement>();
	const parts: HTMLElement[] = [];
	const rows: (() => () => void)[] = [];
	for (const other of layout?.querySelectorAll<HTMLElement>("[data-pane-group]") ?? []) {
		// One of a layout within a pane goes with that pane.
		if (other === group || other.closest("[data-pane-layout]") !== layout || other.offsetWidth === 0) continue;
		for (let at = other; !at.contains(group); at = at.parentElement!) if (at.matches("[data-share]")) cells.add(at);
		parts.push(other, ...(other.children as Iterable<HTMLElement>));
		rows.push(rowOf(other));
	}
	const hold = held([...cells, ...parts]);
	// Pi takes the lines between them out of the page.
	const lines = [...(layout?.querySelectorAll<HTMLElement>("[data-pane-divider]") ?? [])]
		.filter((line) => line.closest("[data-pane-layout]") === layout)
		.map((line) => [boxOf(line), getComputedStyle(line).backgroundColor] as const);
	return () => {
		// Pi says display: none in the element's own style, so this is a rule's (panes.css).
		for (const each of cells) each.setAttribute("data-panes-covered", "");
		const undo = [...rows.map((row) => row()), hold()];
		for (const [box, background] of lines) {
			const line = document.createElement("div");
			line.setAttribute("data-panes-line", "");
			styled(line, { ...placed(box), background });
			layout!.closest("[data-coding-app]")?.append(line);
			undo.push(() => line.remove());
		}
		// The panes reach under the sidebar until the pane has covered it (besideAgain says why).
		if (layout !== null) undo.push(styled(layout, { "margin-inline-start": px(-beside!.start) }));
		return () => {
			for (const each of cells) each.removeAttribute("data-panes-covered");
			for (const each of undo) each();
		};
	};
}

/**
 * `elements` where they are and as large as they are, whatever becomes of what they are in; the answer's answer lets go.
 * By their own style: a rule for a mark on them has all that is in them styled anew, which a long diff feels.
 */
function held(elements: readonly HTMLElement[]): () => () => void {
	const places = elements.map((element) => [element, boxOf(element)] as const).filter(([, { w }]) => w > 0);
	return () => {
		const undo = places.map(([element, box]) => styled(element, placed(box)));
		return () => {
			for (const each of undo) each();
		};
	};
}

const placed = ({ x, y, w, h }: Box) => ({
	position: "fixed",
	inset: `${px(y)} auto auto ${px(x)}`,
	margin: "0",
	"inline-size": px(w),
	"block-size": px(h),
});

/** The tabs and icons where they are in their row: Pi gives it other room as soon as the pane's own frame is another. */
function rowOf(group: HTMLElement): () => () => void {
	const tabs = tabsOf(group);
	const controls = controlsOf(group);
	if (tabs === null || controls === null) return () => () => {};
	const { padding } = getComputedStyle(tabs);
	const { marginRight } = getComputedStyle(controls);
	return () => {
		const undo = [styled(tabs, { padding }), styled(controls, { "margin-right": marginRight })];
		return () => {
			for (const each of undo) each();
		};
	};
}

/** Gives `element` these styles over any other; the answer takes them back. */
function styled(element: HTMLElement, styles: Readonly<Record<string, string>>): () => void {
	for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, "important");
	return () => {
		for (const name of Object.keys(styles)) element.style.removeProperty(name);
		if (element.style.length === 0) element.removeAttribute("style");
	};
}

/** Pi's change of `group`, begun by `change`, and `then` in the same breath: nothing is drawn between the two. */
function changed(group: HTMLElement, change: () => void, then: () => void): Promise<void> {
	return new Promise((done) => {
		const was = group.hasAttribute("data-zoomed");
		const over = () => {
			seen.disconnect();
			clearTimeout(late);
			if (group.isConnected) then();
			done();
		};
		const seen = new MutationObserver(() => {
			if (group.hasAttribute("data-zoomed") !== was) over();
		});
		seen.observe(group, { attributes: true, attributeFilter: ["data-zoomed"] });
		const late = setTimeout(over, 600);
		change();
	});
}

/** Whether `one` reaches as far as `other` at the right and below: what is laid out larger then lies past the window. */
const reaches = (one: Box, other: Box) => right(one) >= right(other) - 1 && one.y + one.h >= other.y + other.h - 1;

/** Zooms `group` by `change`, or back. Answers once Pi's change is in the page; the movement goes on by itself. */
export async function grow(group: HTMLElement, zoomed: boolean, change: () => void): Promise<void> {
	const chat = group.querySelector("[data-transcript-scroller]") !== null;
	const from = partsOf(group);
	if (!zoomed && from.controls !== undefined) edges.set(group, right(from.all) - right(from.controls));
	// All is read before anything is changed: each reading after a change lays the page out.
	const holdRow = rowOf(group);
	const holdParts = held([...group.children] as HTMLElement[]);
	const holdAround = zoomed ? undefined : around(group);
	const sheet = document.createElement("div");
	sheet.setAttribute("data-panes-sheet", "");
	const band = document.createElement("div");
	const page = document.createElement("div");
	sheet.append(page, band);
	const shield = document.createElement("div");
	shield.setAttribute("data-panes-shield", "");
	const undo: (() => void)[] = [];
	let moves: Animation[] = [];
	let begun: number | undefined;
	let over = false;
	let hurry = () => {};
	const hurried = new Promise<void>((done) => {
		hurry = done;
	});
	const end = (pressed = false) => {
		if (over) return;
		over = true;
		hurry();
		for (const move of moves) move.cancel();
		for (const each of undo) each();
		sheet.remove();
		if (!pressed) shield.remove();
		group.removeAttribute("data-panes-growing");
		markZoom();
		setMoving(undefined, own);
	};
	let arrived = () => {};
	const own: Movement = {
		end,
		shield,
		changed: new Promise<void>((done) => {
			arrived = done;
		}),
	};
	setMoving(own);

	/** The sheet under the pane, laid out as `now` is, as large as the larger of `a` and `b`. */
	const place = (a: Parts, b: Parts, now: Parts) => {
		const w = Math.max(a.all.w, b.all.w);
		const h = Math.max(a.all.h, b.all.h);
		sheet.style.cssText = `inset: ${px(now.all.y)} auto auto ${px(now.all.x)}`;
		page.style.cssText = `inline-size: ${px(w)}; block-size: ${px(h)}`;
		band.style.cssText = `inline-size: ${px(w)}; block-size: ${px(Math.max(a.tabs, b.tabs))}`;
		return [w, h] as const;
	};
	/** Moves everything from `a` to `b`, the page laid out as `now` is, which is one of them. */
	const play = (a: Parts, b: Parts, now: Parts) => {
		const frame = boxOf(group);
		const old = moves;
		moves = [];
		const move = (element: Element | null, frames: Keyframe[], ahead = 0) => {
			if (element === null) return;
			const animation = element.animate(frames, TIME);
			if (begun !== undefined) animation.startTime = begun - ahead;
			moves.push(animation);
		};
		const shift = (at: Parts) => [at.all.x - now.all.x, at.all.y - now.all.y] as const;
		const [ax, ay] = shift(a);
		const [bx, by_] = shift(b);
		const [w, h] = place(a, b, now);
		// The pane's parts, never its own frame: Pi measures that, for the room its tabs have in the window's top row.
		for (const part of group.children) {
			// A chat stands in the middle and is read at its end.
			const middle = chat && part.matches("[data-pane-body]");
			const at = (each: Parts, x: number, y: number) => ({
				transform: middle
					? by(x + (each.all.w - now.all.w) / 2, y + each.all.h - each.tabs - (now.all.h - now.tabs))
					: by(x, y),
			});
			move(part, [at(a, ax, ay), at(b, bx, by_)]);
		}
		move(sheet, [{ transform: by(ax, ay) }, { transform: by(bx, by_) }]);
		move(page, [
			{ transform: `scale(${a.all.w / w}, ${a.all.h / h})` },
			{ transform: `scale(${b.all.w / w}, ${b.all.h / h})` },
		]);
		move(band, [{ transform: `scaleX(${a.all.w / w})` }, { transform: `scaleX(${b.all.w / w})` }]);
		if (a.controls !== undefined && b.controls !== undefined && now.controls !== undefined) {
			const icons = (at: Parts) => ({
				transform: by(right(at.controls!) - at.all.x - (right(now.controls!) - now.all.x), 0),
			});
			move(controlsOf(group), [icons(a), icons(b)]);
		}
		// Laid out larger than the sheet is by now, it shows no further than that; what lies past the window's edge anyway
		// needs no such care. The page itself draws this and trails the graphics side when it is busy: so it cuts only
		// where something reaches too far, at the right and below, a little late rather than early, and never at the corner
		// the pane goes by.
		const small = now === a ? b : a;
		if (now.all.w * now.all.h > small.all.w * small.all.h && (chat || !reaches(small.all, now.all))) {
			const clip = (at: Parts) => {
				const past = [right(frame) - right(at.all), frame.y + frame.h - at.all.y - at.all.h];
				return { clipPath: `inset(-100vmax ${past.map((side) => px(side - 1)).join(" ")} -100vmax)` };
			};
			move(group, [clip(a), clip(b)], AHEAD);
			// A chat in the middle reaches too far at each side and above, with what is empty there.
			if (chat) {
				const around = (at: Parts) => {
					const side = px((now.all.w - at.all.w) / 2 - 1);
					return { clipPath: `inset(${px(now.all.h - now.tabs - at.all.h + at.tabs)} ${side} 0px)` };
				};
				move(bodyOf(group), [around(a), around(b)]);
			}
		}
		for (const each of old) each.cancel();
	};
	/**
	 * Goes on with the pane laid out as it will be, measured where it is without the movement. What took long to lay out
	 * takes about as long to draw, and the graphics side moves on meanwhile: the rest begins that much further on, or is
	 * left out, else the pane would step back.
	 */
	const settle = () => {
		const asked = performance.now();
		for (const move of moves) move.cancel();
		const to = partsOf(group);
		const now = performance.now();
		const ahead = now - asked;
		if (begun !== undefined) {
			if (now + ahead - begun > TIME.duration * 0.75) {
				moves = [];
				place(to, to, to);
				return;
			}
			begun -= ahead;
		}
		play(from, to, to);
	};
	const start = () => {
		undo.push(styled(group, { position: "relative", "z-index": "101" }));
		for (const part of group.children) undo.push(styled(part as HTMLElement, { "will-change": "transform" }));
		// Under the pane, not in it: with one put into the pane in use, Safari's engine styles all of it anew.
		(group.closest("[data-coding-app]") ?? document.body).append(sheet);
		group.setAttribute("data-panes-growing", "");
		document.body.append(shield);
	};

	const underWay = async () => {
		await Promise.race([twoFrames(), hurried]);
		begun = (moves[0]?.startTime as number | null) ?? undefined;
	};
	// The name in the window's corner lies over it all, and would shine through the icons going by.
	const name = document.querySelector<HTMLElement>("[data-title-bar] [data-account]");
	if (name !== null) undo.push(styled(name, { opacity: "0" }));
	if (!zoomed) {
		// Where it goes: over all there is, from the window's top.
		const app = appOf(group);
		const space = boxOf(group.closest("[data-pane-layout]") ?? root);
		const all = { x: app.x, y: space.y, w: app.w, h: space.h };
		start();
		play(from, { ...from, all, controls: iconsAt({ ...from, all }, EDGE) }, from);
		await underWay();
	}
	// All held before the change: Pi measures within it, and a long diff would be laid out for each step on the way.
	const letAroundGo = over ? undefined : holdAround?.();
	if (letAroundGo !== undefined) undo.push(letAroundGo);
	// Pi gives the pane's icons its room.
	if (!over && !zoomed && name !== null) undo.push(styled(name, { display: "none" }));
	let letPartsGo = () => {};
	undo.push(() => letPartsGo());
	if (!over && !(zoomed && chat)) {
		const undoRow = holdRow();
		const undoParts = holdParts();
		letPartsGo = () => {
			undoRow();
			undoParts();
		};
	}
	if (zoomed && !over) undo.push(besideAgain(group));
	if (zoomed) start();
	let first = false;
	await changed(group, change, () => {
		if (over) return;
		// Back at the window's edge: it sets off as it is, and is made narrow under way. A chat's words wrap anew, so it is
		// made narrow first, and so is a pane that has to be cut off meanwhile.
		const place = zoomed && !chat ? boxOf(group) : undefined;
		first = place !== undefined && reaches(place, from.all);
		if (place === undefined || !first) {
			letPartsGo();
			settle();
			return;
		}
		const all = { ...place, y: from.tabs > 0 && from.all.y < from.group.y ? from.all.y : place.y };
		const to = { ...from, group: place, all: { ...all, h: place.y + place.h - all.y } };
		play(from, { ...to, controls: iconsAt(to, edges.get(group) ?? EDGE) }, from);
	});
	arrived();
	if (first && !over) {
		await underWay();
		if (!over) {
			letPartsGo();
			settle();
		}
	}
	if (over) return;
	// What is there by then is drawn first: the end leaves the page busy for a moment.
	void Promise.all([twoFrames(), ...moves.map((each) => each.finished)]).then(
		() => end(),
		() => {},
	);
}
