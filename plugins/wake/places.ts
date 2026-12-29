// Where the page's links go.

import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { homePath } from "@earendil-works/pi-roam/v1/web";
import { AutomationsApp } from "./board.ts";

/** Sessions show in Coding: without a word a link stays in the app it is in. */
export const IN_CODING = { kind: "app", app: CodingApp } as const;
/** The Automations page, on automation `thing` where one is given. */
export const appPath = (thing?: string) => homePath(thing === undefined ? [] : [thing], AutomationsApp);
