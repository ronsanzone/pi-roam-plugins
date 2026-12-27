// An agent's call of the plugin's close tool, seen by the page: real sessions, their model's answers the test's.
// roam-test: plugins shared node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider
import { it } from "node:test";
import { assertCloseReporters } from "../../../shared/pane-close/test/close-request.tsx";
import { UsagePaneClose } from "../contract.ts";
import { UsagePane } from "../contract.web.ts";

it("closes only closable Usage tabs in each area of the requesting session", async () => {
	await assertCloseReporters(UsagePaneClose, UsagePane.part, "ronsanzone__usage__pane__close");
});
