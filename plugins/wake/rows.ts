// The board's rows on the page: one hold, whoever shows them.
import { idOf, PI_WORKSPACE, ThingsList } from "@earendil-works/pi-roam/v1";
import { useHeld, useThing } from "@earendil-works/pi-roam/v1/web";
import { BoardKind, type BoardRow } from "./board.ts";

const LIST = ["list"] as const;
const ROWS = ["rows"] as const;

/** Every automation of this Pi; `undefined` until they are here, `null` for a reader who may not see them. */
export function useRows(): readonly BoardRow[] | null | undefined {
	const list = useHeld(ThingsList, { workspace: PI_WORKSPACE, kind: BoardKind.name, from: "" }, LIST);
	const row = list.kind === "ready" ? list.held.data.list.rows[0] : undefined;
	const thing = row === undefined ? undefined : idOf(BoardKind, row);
	const board = useThing(BoardKind, PI_WORKSPACE, thing, ROWS);
	if (board.kind === "ready") return board.held.data.rows;
	const none =
		list.kind === "ready" ? thing === undefined || board.kind === "unavailable" : list.kind === "unavailable";
	return none ? null : undefined;
}
