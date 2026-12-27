import assert from "node:assert/strict";
import type { Contract, SessionId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { sessionCalling, writeTo } from "./closing.node.ts";
import { sidePaneId, TabNameReporters, tabArea } from "./tabs.tsx";

function closeTabFixture(part: string) {
	const bare = sidePaneId(part);
	const routed = sidePaneId(part, ["background/route", "detail"]);
	const locked = sidePaneId(part, ["locked"]);
	const similar = sidePaneId(`${part}-other`, ["route"]);
	return {
		...tabArea(similar, [bare, locked, sidePaneId("ronsanzone.other.pane"), routed], [locked]),
		expected: [bare, routed],
	};
}

function CloseReady({ contract, session }: { readonly contract: Contract; readonly session: SessionId }) {
	const hold = useHeld(contract, { session }, []);
	const [ready, setReady] = useState(false);
	// Let the preceding reporters commit their passive useEvents subscriptions before the agent is asked.
	useEffect(() => setReady(hold.kind === "ready"), [hold.kind]);
	return <span data-close-ready={ready ? session : undefined} hidden />;
}

/**
 * Exercises the real registered reporters, though no pane body is mounted, over two real sessions whose agents call
 * the plugin's close tool: `contract` tells the page of it, `part` is the pane's.
 */
export async function assertCloseReporters(contract: Contract, part: string, tool: string) {
	const page = await componentPage({
		builtIns: [
			"things",
			"chrome",
			"commands",
			"preferences",
			"sessions",
			"transcript",
			"mentions",
			"layout",
			"coding",
			"providers",
		],
	});
	const session = await sessionCalling(page.team, tool);
	const otherSession = await sessionCalling(page.team, tool);
	const left = closeTabFixture(part);
	const rightId = sidePaneId(part, ["right"]);
	const right = tabArea(rightId, []);
	const otherId = sidePaneId(part, ["other"]);
	const other = tabArea(otherId, []);
	const lockedId = sidePaneId(part, ["not-closable"]);
	const locked = tabArea(lockedId, [], [lockedId]);
	page.render(
		<>
			<TabNameReporters part={part} pieces={[[]]} session={session} tabs={left.tabs} />
			<TabNameReporters part={part} pieces={[[]]} session={session} tabs={right.tabs} />
			<TabNameReporters part={part} pieces={[[]]} session={session} tabs={locked.tabs} />
			<TabNameReporters part={part} pieces={[[]]} session={otherSession} tabs={other.tabs} />
			<CloseReady contract={contract} session={session} />
			<CloseReady contract={contract} session={otherSession} />
		</>,
	);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-close-ready]").length, 2));
	assert.deepEqual([left.closed, right.closed, locked.closed, other.closed], [[], [], [], []]);

	await writeTo(session);
	await waitFor(() => {
		assert.deepEqual(left.closed, [left.expected]);
		assert.deepEqual(right.closed, [[rightId]]);
	});
	assert.deepEqual(other.closed, []);

	await writeTo(otherSession);
	await waitFor(() => assert.deepEqual(other.closed, [[otherId]]));
	assert.equal(left.closed.length, 1);
	assert.equal(right.closed.length, 1);
	assert.deepEqual(locked.closed, []);
}
