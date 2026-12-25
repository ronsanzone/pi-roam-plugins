// A routine's Settings part on page stand-ins.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type Routine, RoutineKind } from "../contract.ts";
import { RoutineSettings, SETTINGS_READ } from "../routine-settings.tsx";

const pi = ids.workspace("pi");
const thing = ids.thing("r1", RoutineKind);
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };
const DUE = Date.UTC(2026, 11, 25, 16);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

function Settings() {
	const hold = useThing(RoutineKind, pi, thing, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<RoutineSettings held={hold.held} kept={null} readOnly={false} route={NO_ROUTE} thing={thing} workspace={pi} />
	) : null;
}

async function opened(start: Routine, ticks: ("read" | "edit")[]) {
	const routine = standInValue<Routine>(start);
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing, kind: RoutineKind.name, name: "Morning brief", ticks }],
			},
			serve: [
				standIn(RoutineKind, ({ self, answer }) => ({
					routine: () => routine.watch(self),
					change: (args, ctx) => answer("change", args, ctx),
					setPaused: async ({ paused }) => {
						routine.set({ ...start, paused, next: paused ? null : start.next });
						return null;
					},
					runNow: (args, ctx) => answer("runNow", args, ctx),
				})),
			],
		},
		context,
	);
	page.render(<Settings />);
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
	next: DUE,
	running: null,
	history: [past("a", "failed", "no such model"), past("b", "missed", "")],
};
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

it("says when it runs in plain words and why a run went wrong, and switches it off", async () => {
	const on = await opened(BRIEF, ["read", "edit"]);
	await waitFor(() => assert.match(text("[data-routine-when]"), /Weekdays at 8:00\sAM/));
	assert.match(text('[data-routine-past="failed"]'), /no such model/);
	assert.match(text('[data-routine-past="missed"]'), /wasn't running/);
	await on.user.click(document.querySelector("[data-routine-on] [role=switch], [data-routine-on][role=switch]")!);
	await waitFor(() => assert.match(text("[data-routine-next]"), /Paused/));
	assert.deepEqual(on.errors, []);
});

it("offers a reader nothing to press", async () => {
	await opened(BRIEF, ["read"]);
	await waitFor(() => assert.notEqual(text("[data-routine-when]"), ""));
	assert.ok(!document.querySelector("[data-routine-run]"));
});
