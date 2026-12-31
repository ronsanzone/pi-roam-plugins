// Two things about Pi's keys for its panes, cmd+; and another one after it.
//
// - Where the second can't act (the next tab, with one tab; the pane at the left, with none there) Pi lets it go on, and
//   it was written into the message, or typed in the terminal. It is taken away here, and only then: the first of the two
//   was Pi's, the second is one of its pane keys, and nothing handles it.
// - A key that leads to the chat puts the focus on the pane's frame, where what one types is lost. The caret goes into
//   its message box, as Pi's own keys lead into a terminal.
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import {
	appleDevice,
	type BoundKey,
	bindingsOf,
	Commands,
	commandsAt,
	isModifierKey,
	KeyRules,
	pressedOf,
	pressedStep,
	stepIndexKey,
} from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";

const PANE_KEY = "pi.layout.";
/** What leads to another pane or tab, closing one among them. */
const LEADS = /^pi\.layout\.(focus-|previous-tab$|next-tab$|tab$|close$)/;
const FRAME = "[data-pane-body]";
const BOX = '[data-composer-field] :is([contenteditable]:not([contenteditable="false"]), textarea)';
/** So long after such a key the frame's focus is its doing. */
const SOON = 600;

export function usePaneKeys(): void {
	const commands = useRegistry(Commands);
	const rules = useRegistry(KeyRules);
	useEffect(() => {
		const apple = appleDevice();
		const two: BoundKey[] = [];
		for (const keys of bindingsOf(commands, rules, apple).byCommand.values())
			for (const key of keys) if (key.steps.length === 2) two.push(key);
		const nameOf = (event: KeyboardEvent) => stepIndexKey(pressedStep(pressedOf(event), apple), apple);
		/** The press before this one, unless the focus moved or something was clicked since. */
		let before: KeyboardEvent | undefined;
		let led = 0;
		const forget = () => {
			before = undefined;
		};
		// Before anything on the page hears of it, the terminal too.
		const pressed = (event: KeyboardEvent) => {
			// A first one held down keeps Pi waiting.
			if (event.repeat || isModifierKey(event.key)) return;
			// Whether Pi took the first one is asked only now: its listener may be older than this one or younger.
			const first = before?.defaultPrevented ? nameOf(before) : undefined;
			before = event;
			if (first === undefined || event.isComposing) return;
			const name = nameOf(event);
			const meant = two.filter(
				({ command, steps }) =>
					command.startsWith(PANE_KEY) &&
					stepIndexKey(steps[0], apple) === first &&
					stepIndexKey(steps[1]!, apple) === name,
			);
			if (meant.length === 0) return;
			forget();
			const handled = new Set(commandsAt(document.activeElement).map(({ command }) => command));
			const runs = meant.find(({ command }) => handled.has(command));
			if (runs !== undefined) {
				if (LEADS.test(runs.command)) led = performance.now();
				return;
			}
			event.preventDefault();
			event.stopImmediatePropagation();
			// Pi waits no longer, as after a press elsewhere.
			window.dispatchEvent(new FocusEvent("focusout"));
		};
		const came = ({ target }: FocusEvent) => {
			forget();
			if (performance.now() - led > SOON || !(target instanceof Element) || !target.matches(FRAME)) return;
			const box = target.querySelector<HTMLElement>(BOX);
			// Once Pi has seen its frame focused: until then it would focus it again.
			if (box !== null)
				queueMicrotask(() => {
					if (document.activeElement === target) box.focus({ preventScroll: true });
				});
		};
		window.addEventListener("keydown", pressed, true);
		window.addEventListener("pointerdown", forget, true);
		document.addEventListener("focusin", came);
		document.addEventListener("focusout", forget);
		return () => {
			window.removeEventListener("keydown", pressed, true);
			window.removeEventListener("pointerdown", forget, true);
			document.removeEventListener("focusin", came);
			document.removeEventListener("focusout", forget);
		};
	}, [commands, rules]);
}
