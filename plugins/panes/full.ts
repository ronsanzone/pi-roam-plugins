// The phone's zoom: one pane shows there already, so it means that what is around it goes. Our own state, as Pi has none.
import { useSyncExternalStore } from "react";

let full = false;
const heard = new Set<() => void>();
const follow = (call: () => void) => {
	heard.add(call);
	return () => void heard.delete(call);
};

/** `still`: without the movement, for a page that changed its shape. */
export function setFull(next: boolean, still = false): void {
	if (next === full) return;
	const change = () => {
		full = next;
		document.documentElement.toggleAttribute("data-panes-full", next);
		document.documentElement.removeAttribute("data-panes-write");
		for (const call of heard) call();
	};
	if (!still && document.startViewTransition) document.startViewTransition(change);
	else change();
}
export const isFull = () => full;
export const useFull = () => ({ on: useSyncExternalStore(follow, () => full), set: (next: boolean) => setFull(next) });
