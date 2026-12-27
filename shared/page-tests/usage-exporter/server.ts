// Stands for a plugin that ships usage elsewhere, in Usage's component tests: none is there until a test says so.
// roam-test: keeps state (how the exporter stands)
import { contribute, defineFacet, plugin, type TableItem } from "@earendil-works/pi-roam/v1";
import type { UsageExporter } from "../../../plugins/usage/contract.server.ts";
import { Exporter, type Shipping } from "./contract.ts";
import { exporterPlugin } from "./plugin.ts";

/** Usage's registry by its name, as Chord binds it: `contract.server.ts` is in a folder this one may not import from. */
const UsageExporters = plugin("ronsanzone.usage").registry<
	readonly UsageExporter[],
	ReadonlyMap<string, TableItem<UsageExporter>>
>("exporters", { version: 1 });

export default defineFacet((host) => {
	let shipping: Shipping | null = null;
	let there: (exporters: readonly UsageExporter[]) => void = () => {};
	const listeners = new Set<() => void>();
	const exporter: UsageExporter = {
		id: exporterPlugin.name,
		status: async () => shipping ?? { configured: false, label: null },
		subscribe: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		recordDeltas: async () => {},
		queryRemote: async () => null,
	};
	contribute(host, exporterPlugin.id("exporters"), (self) => {
		const exporters = self.writable<readonly UsageExporter[]>([]);
		there = (now) => exporters.set(now);
		self.contribute(UsageExporters, exporters);
	});
	host.serve(Exporter, () => ({
		ship: async ({ shipping: next }) => {
			const before = shipping;
			shipping = next;
			if (next === null) there([]);
			else if (before === null) there([exporter]);
			else for (const listener of listeners) listener();
			return null;
		},
	}));
});
