import { useEffect, useLayoutEffect, useRef } from "react";
import type { Note } from "../../model/marks.ts";
import { useHost } from "../host.ts";
import { useDesk } from "../state.tsx";
import { Thread } from "./Thread.tsx";

/** Fingers: a small window to scroll in is no place to read, and a keyboard takes half of the screen. */
export const TOUCH = () => matchMedia("(pointer: coarse)").matches;

/**
 * Whether a note opens over the map. One on lines stands in the code, under them; to read it on a touch screen it comes
 * out of there, and can be as large as the pane. In a round the code shown is the new edits, and a note may be on none.
 */
export const floats = (note: Note, files: { has(path: string): boolean }, round: boolean | undefined) =>
	round === true || note.anchor.kind !== "lines" || !files.has(note.anchor.path) || TOUCH();

/** The open note over the map, small or as large as the pane. `onTall`: the map makes way for it. */
export function Panel({ note, onTall }: { note: Note; onTall(tall: boolean): void }) {
	const { Tool } = useHost();
	const { setOpenNote, large: asked, setLarge: setAsked } = useDesk();
	const tall = asked ?? (TOUCH() && note.messages.length > 0);
	useLayoutEffect(() => {
		onTall(tall);
		return () => onTall(false);
	}, [tall, onTall]);
	const root = useRef<HTMLDivElement>(null);
	useCovered(root);
	return (
		<div
			className="float"
			data-tall={tall || undefined}
			ref={root}
			onClickCapture={(e) => {
				// A name in an answer leads to its code, which has to be seen.
				if (tall && (e.target as Element).closest("code[data-to]")) setAsked(false);
			}}
			onKeyDown={(e) => {
				if (e.key !== "Escape") return;
				e.stopPropagation();
				asked && !TOUCH() ? setAsked(false) : setOpenNote(undefined);
			}}
		>
			<Thread
				id={note.id}
				open
				tool={
					<Tool
						icon={tall ? "shrink" : "expand"}
						label={tall ? "Make it small" : "Make it large"}
						press={() => setAsked(!tall)}
					/>
				}
			/>
		</div>
	);
}

/** Keeps the panel above a keyboard that lies over the page. Where the page gets shorter instead, nothing is covered. */
function useCovered(root: React.RefObject<HTMLDivElement | null>) {
	useEffect(() => {
		const view = window.visualViewport;
		if (!view) return;
		const look = () => {
			const map = root.current?.closest(".gneiss")?.getBoundingClientRect();
			// A page pinched larger shows a piece of itself, and nothing covers it.
			const covered = map && view.scale < 1.05 ? map.bottom - (view.offsetTop + view.height) : 0;
			root.current?.style.setProperty("--covered", `${Math.max(0, Math.round(covered))}px`);
		};
		look();
		view.addEventListener("resize", look);
		view.addEventListener("scroll", look);
		return () => {
			view.removeEventListener("resize", look);
			view.removeEventListener("scroll", look);
		};
	}, [root]);
}
