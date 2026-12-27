// Where a page's scrolled parts stand, told by what is at their top edge rather than by a distance: the same words stand
// there in a frame of another width and height. The studio's frames share one, so they scroll together.

/** The element at the edge, by its place among the page's elements, and how much of it is past the edge; or the end. */
type Place = { readonly at: number; readonly past: number } | "end";

export class Places {
	readonly #parts = new Map<number, Place>();
	readonly #heard = new Set<(part: number) => void>();

	get parts(): Iterable<number> {
		return this.#parts.keys();
	}

	set(part: number, place: Place): void {
		this.#parts.set(part, place);
		for (const heard of this.#heard) heard(part);
	}

	listen(heard: (part: number) => void): () => void {
		this.#heard.add(heard);
		return () => this.#heard.delete(heard);
	}

	/** Scrolls `part`, one of `elements` by its place among them, to where it stands. */
	apply(part: number, elements: readonly Element[]): void {
		const place = this.#parts.get(part);
		const scroller = elements[part];
		if (place === undefined || scroller === undefined) return;
		if (place === "end") {
			scroller.scrollTop = reversed(scroller) ? 0 : scroller.scrollHeight;
			return;
		}
		const edge = elements[place.at]?.getBoundingClientRect();
		if (edge === undefined) return;
		scroller.scrollTop += edge.top + place.past * edge.height - scroller.getBoundingClientRect().top;
	}
}

/**
 * Where `scroller` stands now, `indexOf` giving an element's place among the page's; `undefined` where it is by an
 * element that has none.
 */
export function placeOf(scroller: Element, indexOf: (element: Element) => number | undefined): Place | undefined {
	const room = scroller.scrollHeight - scroller.clientHeight;
	if ((reversed(scroller) ? -scroller.scrollTop : room - scroller.scrollTop) <= 1) return "end";
	const { top } = scroller.getBoundingClientRect();
	let edge = scroller;
	for (;;) {
		const next = [...edge.children].find((child) => {
			const { height, bottom } = child.getBoundingClientRect();
			return height > 0 && bottom > top + 1 && /static|relative/.test(styleOf(child).position);
		});
		if (next === undefined) break;
		edge = next;
	}
	const box = edge.getBoundingClientRect();
	const at = indexOf(edge);
	return at === undefined ? undefined : { at, past: (top - box.top) / box.height };
}

const styleOf = (element: Element) => element.ownerDocument.defaultView!.getComputedStyle(element);

/** A chat in a browser without scroll anchoring lies on its end: its scroll counts from there. */
const reversed = (element: Element) => styleOf(element).flexDirection === "column-reverse";
