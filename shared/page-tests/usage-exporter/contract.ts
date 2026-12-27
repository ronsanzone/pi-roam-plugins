import { bool, method, nullable, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { exporterPlugin } from "./plugin.ts";

export const Shipping = obj({ configured: bool(), label: nullable(str()) });
export type Shipping = Static<typeof Shipping>;

export const Exporter = exporterPlugin.local("exporter", {
	version: 1,
	params: {},
	members: {
		/** Says how the exporter stands, and that it changed; `null`: none is there, as at the start. */
		ship: method(obj({ shipping: nullable(Shipping) })),
	},
});
