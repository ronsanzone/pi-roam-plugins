// Adds the paste box (`signed-out.ts`) to the page while it holds no sign-in.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { homescreenPlugin } from "./plugin.ts";
import { SIGNED_OUT_SCRIPT } from "./signed-out.ts";

export default defineFacet((host) => {
	contribute(host, homescreenPlugin.id("paste-box"), (self) => {
		self.contribute(PageHeadScripts, { source: SIGNED_OUT_SCRIPT, when: "signedOut" });
	});
});
