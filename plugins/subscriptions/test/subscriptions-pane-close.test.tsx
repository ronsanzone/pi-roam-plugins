// An agent's call of the plugin's close tool, seen by the page: real sessions, their model's answers the test's.
// roam-test: plugins shared node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider
import { it } from "node:test";
import { assertCloseReporters } from "../../../shared/pane-close/test/close-request.tsx";
import { SubscriptionsPaneClose } from "../contract.ts";
import { SubscriptionsPane } from "../contract.web.ts";

it("closes only closable Subscriptions tabs in each area of the requesting session", async () => {
	await assertCloseReporters(SubscriptionsPaneClose, SubscriptionsPane.part, "ronsanzone__subscriptions__pane__close");
});
