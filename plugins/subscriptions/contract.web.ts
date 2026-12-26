// Web contract for `ronsanzone.subscriptions`: exports the session `sidePart` token so other parts can open it.

import { plugin } from "@earendil-works/pi-roam/v1/web";

const subscriptionsWeb = plugin("ronsanzone.subscriptions");

/** The session-area Subscriptions split/tab pane (`~side/ronsanzone.subscriptions.pane`). */
export const SubscriptionsPane = subscriptionsWeb.sidePart<undefined>("pane");
