import type { Anchor } from "../model/marks.ts";

/**
 * What one types and has not added yet, on this device: closing a note, turning the phone or leaving the page loses
 * none of it. What is added is kept by Pi.
 */
export interface Typed {
	text: string;
	anchor?: Anchor;
	at: number;
}
const PREFIX = "gneiss:typed:";
const KEPT = 60 * 86_400_000;
const memory = new Map<string, Typed>();

/** By what the note is about, as one that is not there yet has no name. The content goes on, and it stays the same note. */
export const typedName = (place: string, anchor: Anchor | undefined) => {
	if (anchor?.kind !== "lines") return `${place} ${JSON.stringify(anchor)}`;
	const { content: _, quote: __, ...where } = anchor;
	return `${place} ${JSON.stringify(where)}`;
};
export function typed(name: string): string {
	return read(name)?.text ?? "";
}
function read(name: string): Typed | undefined {
	const here = memory.get(name);
	if (here) return here;
	try {
		const kept = localStorage.getItem(PREFIX + name);
		return kept ? (JSON.parse(kept) as Typed) : undefined;
	} catch {
		return undefined;
	}
}
export function type(name: string, text: string, anchor?: Anchor): void {
	if (!text) memory.delete(name);
	else memory.set(name, { text, at: Date.now(), ...(anchor ? { anchor } : {}) });
	try {
		if (!text) localStorage.removeItem(PREFIX + name);
		else localStorage.setItem(PREFIX + name, JSON.stringify(memory.get(name)));
	} catch {
		// Without room there, it is held for as long as the page is.
	}
}
/** Those begun on a place and not added. Of long ago, they go. */
export function begun(place: string): { name: string; typed: Typed & { anchor: Anchor } }[] {
	const names = new Set([...memory.keys()]);
	try {
		for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) names.add(key.slice(PREFIX.length));
	} catch {
		// As above.
	}
	return [...names].flatMap((name) => {
		const one = read(name);
		if (!one || Date.now() - one.at > KEPT) {
			type(name, "");
			return [];
		}
		return name.startsWith(`${place} `) && one.anchor ? [{ name, typed: { ...one, anchor: one.anchor } }] : [];
	});
}
