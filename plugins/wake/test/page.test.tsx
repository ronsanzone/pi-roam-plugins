// A routine's Settings part in a page of a real browser, over a routine of a real session as the server has it.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type Routine, type RoutineId, RoutineKind } from "../contract.ts";
import { wakePlugin } from "../plugin.ts";
import { RoutineSettings, SETTINGS_READ } from "../routine-settings.tsx";
import { storeRoutine } from "./stored.node.ts";

const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };
const DUE = Date.UTC(2026, 11, 25, 16);
/** Due so far on that no look of the server's clock runs it. */
const NEXT = Date.UTC(2099, 11, 25, 16);

function Settings({ session, thing }: { readonly session: WorkspaceId; readonly thing: RoutineId }) {
	const hold = useThing(RoutineKind, session, thing, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<RoutineSettings
			held={hold.held}
			kept={null}
			readOnly={false}
			route={NO_ROUTE}
			thing={thing}
			workspace={session}
		/>
	) : null;
}

async function opened(routine: Routine, as: "viewer" | "editor") {
	const page = await componentPage({ as, builtIns: ["things", "transcript", "mentions", "preferences"] });
	// Not the person: who makes a session has every right there.
	const by = { kind: "plugin", plugin: wakePlugin.name } as const;
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.team,
		name: "Bot",
		input: {},
		by,
	});
	const { instruction, schedule } = routine;
	const made = await page.things.make({
		kind: RoutineKind.name,
		workspace: session,
		name: "Morning brief",
		input: { instruction, schedule },
		by,
	});
	const thing = made as RoutineId;
	await storeRoutine(thing, routine);
	page.render(<Settings session={session} thing={thing} />);
	return page;
}

const past = (id: string, state: Routine["history"][number]["state"], said: string) => ({
	id,
	due: DUE,
	at: DUE,
	sent: DUE,
	manual: false,
	state,
	said,
	ended: DUE,
});
const BRIEF: Routine = {
	instruction: "Write the brief.",
	schedule: { kind: "days", days: ["fri", "mon", "tue", "wed", "thu"], time: "08:00", zone: "America/Los_Angeles" },
	paused: false,
	next: NEXT,
	running: null,
	history: [past("a", "failed", "no such model"), past("b", "missed", "")],
};
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

it("says when it runs in plain words and why a run went wrong, and switches it off", async () => {
	const on = await opened(BRIEF, "editor");
	await waitFor(() => assert.match(text("[data-routine-when]"), /Weekdays at 8:00\sAM/));
	assert.match(text('[data-routine-past="failed"]'), /no such model/);
	assert.match(text('[data-routine-past="missed"]'), /wasn't running/);
	await on.user.click(document.querySelector("[data-routine-on] [role=switch], [data-routine-on][role=switch]")!);
	await waitFor(() => assert.match(text("[data-routine-next]"), /Paused/));
});

it("offers a reader nothing to press", async () => {
	await opened(BRIEF, "viewer");
	await waitFor(() => assert.match(text("[data-routine-when]"), /Weekdays/));
	assert.ok(!document.querySelector("[data-routine-run]"));
});
