// Who gets what on a board: a Viewer looks, a Participant draws, an Editor runs code on the canvas.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind } from "../contract.ts";
import { tldrawPlugin } from "../plugin.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof BoardKind>;
beforeEach(async () => {
	k = await kindServer({ name: tldrawPlugin.name, root: ROOT, server }, BoardKind, context);
});
afterEach(() => k.close());

for (const [role, live, code] of [
	["viewer", false, false],
	["participant", true, false],
	["editor", true, true],
] as const) {
	it(`gives a ${role} its ticks`, async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi);
		await k.role(k.pi, board, { kind: "person", person: ann.person }, role);
		await k.holding(ann, k.pi, board, async (ref) => {
			assert.ok(ref.status !== undefined && ref.screenshot !== undefined);
			assert.equal(ref.goLive !== undefined, live);
			assert.equal(ref.run !== undefined, code);
			assert.equal(ref.writeScript !== undefined, code);
			assert.ok(ref.recipes !== undefined && ref.readScript !== undefined);
		});
	});
}
