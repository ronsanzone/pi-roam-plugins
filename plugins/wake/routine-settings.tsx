// An automation's Settings part: the same as on the Automations page. Name, place and Delete are Settings' own rows.
import type { ThingSettingsProps } from "@earendil-works/pi-roam/v1/web";
import type { RoutineKind } from "./contract.ts";
import { Detail } from "./detail.tsx";
import { useWords } from "./words.ts";

export const SETTINGS_READ = ["routine"] as const;

export function RoutineSettings({
	held,
	readOnly,
	workspace,
}: ThingSettingsProps<typeof RoutineKind, typeof SETTINGS_READ>) {
	const { trigger } = useWords();
	const { routine } = held.data;
	return (
		<Detail
			automation={routine}
			edit={readOnly ? undefined : held.can.edit}
			name={trigger(routine)}
			workspace={workspace}
		/>
	);
}
