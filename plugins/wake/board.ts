// The Automations page (`ronsanzone.wake.board`): every automation of this Pi, a fixed thing of Pi the
// app reads. It only shows them; each is changed as the thing it is. Data only.
import { admin, arr, type IdOf, obj, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Automation, RoutineId } from "./contract.ts";
import { messages } from "./messages.ts";
import { wakePlugin } from "./plugin.ts";

export const BoardRow = obj({ thing: RoutineId, workspace: WorkspaceId, name: str(), automation: Automation });
export type BoardRow = Static<typeof BoardRow>;

export const BoardKind = wakePlugin.thing("board", {
	version: 1,
	state: { rows: arr(BoardRow) },
	ticks: { read: { label: messages.message("tickRead"), gives: ["rows"], atLeast: admin } },
	seed: { name: "Automations", input: {} },
	input: obj({}),
});
export type BoardId = IdOf<typeof BoardKind>;
/** The page, an app of its own. */
export const AutomationsApp = wakePlugin.app("app");
