// The plan of the coordinator whose session shows, held for the page.
import { idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { CoordinatorKind } from "./contract.ts";

const READ = ["plan"] as const;

export const workspaceOf = (session: SessionId) => session as string as WorkspaceId;

/** The coordinator of `session`, with what the reader may do; `undefined` in any other session, and while it loads. */
export function usePlan(session: SessionId) {
	const workspace = workspaceOf(session);
	const things = useThings(workspace, { kind: CoordinatorKind });
	const row = things.kind === "ready" ? things.rows.findLast((each) => !each.hidden) : undefined;
	const hold = useThing(CoordinatorKind, workspace, row && idOf(CoordinatorKind, row), READ);
	if (hold.kind !== "ready") return undefined;
	const { plan } = hold.held.data;
	return plan.coordinator === session ? { plan, held: hold.held } : undefined;
}
export type Planned = NonNullable<ReturnType<typeof usePlan>>;
