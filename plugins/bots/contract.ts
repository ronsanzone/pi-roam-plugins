// A person's own mark on a project: it shows as a bot in their sidebar. Shared by the server, which serves it, and the
// page, which sets and reads it.
import { bool } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "./plugin.ts";

/** Whether the person shows a project as a bot; the fallback `false` is stored as no mark. */
export const BotMark = botsPlugin.mark("bot", bool(), false);
