// Pi's own pane commands, on the pane a button or a key belongs to. Icons and keys go through the same functions here, so
// they do and show the same thing.
import type { Command } from "@earendil-works/pi-roam/v1/web";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { grow } from "./grow.ts";
import { holdChat } from "./kept-places.ts";
import { panesPlugin } from "./plugin.ts";
import { endMoving, still, travel } from "./travel.ts";

type Pis = "split-right" | "split-down" | "zoom" | "move-left" | "move-right" | "move-up" | "move-down";
export type Edge = "right" | "down";

/** Pi's commands as `useCommand` and a tooltip's keys need them: by their id. */
const pis = (name: Pis): Command => ({ id: `pi.layout.${name}`, title: panesPlugin.id(name) as never });
export const Zoom = pis("zoom");
export const Split: Readonly<Record<Edge, Command>> = { right: pis("split-right"), down: pis("split-down") };

const GROUP = "[data-pane-group]";
export const groupOf = (element: Element | null) => element?.closest<HTMLElement>(GROUP) ?? null;
const bodyOf = (group: Element) => group.querySelector<HTMLElement>(":scope > [data-pane-body]");
const focusedGroup = () => document.querySelector<HTMLElement>(`${GROUP}[data-focused]`);

/** Waits for what React draws. By timers: while the browser holds the page still for a movement, no frame comes. */
async function until<T>(read: () => T | null | undefined | false): Promise<T | undefined> {
	for (const end = performance.now() + 600; performance.now() < end; ) {
		const value = read();
		if (value) return value;
		await new Promise((done) => setTimeout(done, 4));
	}
	return undefined;
}

/** Pi's commands act on the focused pane: gives `group` the focus as a press in it does, with no step for Back. */
async function focus(group: HTMLElement): Promise<void> {
	if (group.hasAttribute("data-focused")) return;
	bodyOf(group)?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
	await until(() => group.hasAttribute("data-focused"));
}

let asking = false;
/** Wraps our handler of one of Pi's commands: it stands aside while we run Pi's. */
export const ours = (act: () => void) => () => {
	if (!asking) act();
};

const handlersOf = (group: HTMLElement, id: string) =>
	commandsAt(bodyOf(group))
		.find((each) => each.command === id)
		?.scope.handlers.get(id) ?? [];
/** The handler Pi asks for `command` in `group`. */
export const newestHandler = (group: HTMLElement, command: Command) => handlersOf(group, command.id).at(-1);

/** Runs Pi's handler of `name` for the focused pane, past ours. */
function run(group: HTMLElement, name: Pis): void {
	asking = true;
	try {
		for (const handler of [...handlersOf(group, `pi.layout.${name}`)]) handler.run(undefined);
	} finally {
		asking = false;
	}
}

let settled: Promise<void> = Promise.resolve();
/** Zooms `group`, or back. One asked for during another comes after its change, not after its movement. */
export function zoom(group: HTMLElement): Promise<void> {
	endMoving();
	// One that failed has said so already (the page's errors); the next goes on.
	settled = settled
		.catch(() => {})
		.then(async () => {
			await focus(group);
			const zoomed = group.hasAttribute("data-zoomed");
			const change = () => {
				// Taken off first on the way out, and left to Pi's own mark on the way in (grow.ts): the other way round a long
				// diff is laid out twice.
				if (zoomed) document.documentElement.removeAttribute("data-panes-zoomed");
				run(group, "zoom");
			};
			if (still()) {
				change();
				await until(() => group.hasAttribute("data-zoomed") !== zoomed);
				return;
			}
			try {
				await grow(group, zoomed, change);
			} catch (error) {
				// Nothing of it may stay over the page.
				endMoving();
				throw error;
			}
		});
	return settled;
}

/** Splits the shown tab off a group of several. */
export async function split(group: HTMLElement, edge: Edge): Promise<void> {
	await focus(group);
	const count = () => document.querySelectorAll(GROUP).length;
	const before = count();
	await travel(group, async () => {
		run(group, `split-${edge}`);
		await until(() => count() !== before);
	});
}

/**
 * Splits `group` for a view `open` opens. Pi opens it where its own rule says; from there it is moved into `group` and
 * split off it, all behind one movement.
 */
export async function splitFor(group: HTMLElement, edge: Edge, open: () => void): Promise<void> {
	await travel(group, async () => {
		const putChatBack = holdChat(group);
		await lead(group, edge, open);
		await putChatBack();
	});
}

async function lead(group: HTMLElement, edge: Edge, open: () => void): Promise<void> {
	const key = group.dataset.paneGroup!;
	const now = () => document.querySelector<HTMLElement>(`${GROUP}[data-pane-group="${CSS.escape(key)}"]`);
	const shown = () => bodyOf(focusedGroup() ?? document.body)?.dataset.pane;
	const before = shown();
	open();
	if ((await until(() => shown() !== before && focusedGroup())) === undefined) return;
	for (let left = 4; left > 0; left--) {
		const at = focusedGroup();
		const target = now();
		if (at === null || target === null) return;
		if (at === target) {
			const groups = document.querySelectorAll(GROUP).length;
			run(at, `split-${edge}`);
			await until(() => document.querySelectorAll(GROUP).length !== groups);
			return;
		}
		const a = at.getBoundingClientRect();
		const t = target.getBoundingClientRect();
		const alone = at.querySelectorAll("[data-pane-tab]").length === 1;
		const beside = Math.abs(a.left - t.right) < 12 && Math.abs(a.top - t.top) < 12;
		const below = Math.abs(a.top - t.bottom) < 12 && Math.abs(a.left - t.left) < 12;
		if (alone && (edge === "right" ? beside : below)) return;
		run(
			at,
			a.left >= t.right - 12
				? "move-left"
				: a.right <= t.left + 12
					? "move-right"
					: a.top >= t.bottom - 12
						? "move-up"
						: "move-down",
		);
		if ((await until(() => focusedGroup() !== at)) === undefined) return;
	}
}
