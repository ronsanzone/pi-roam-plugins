// The names of the coordinator's side views, and what the page remembers of them.
import { bool, checkValue, SessionId } from "@earendil-works/pi-roam/v1";
import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";

const web = plugin("ronsanzone.projects");

export const OverviewPane = web.sidePart<undefined>("overview");
export const WorkerPane = web.sidePart<SessionId>("worker");

/** Whether the Overview opened by itself in a session already: once, and never again after the person closed it. */
export const OpenedOnce = web.pageSlot("opened-once", { initial: false, stored: { version: 1, schema: bool() } });

/** A worker's tab: its session, checked (the address is a trust boundary). */
export const workerRoute: RouteShape<SessionId> = {
	parse: ([session, ...inner]) =>
		session === undefined || checkValue(SessionId, session) !== undefined
			? undefined
			: { value: session as SessionId, inner },
	format: (session) => [session],
};
