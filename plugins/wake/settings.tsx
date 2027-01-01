// An automation's Settings part: the same as on the Automations page. Name, place and Delete are Settings' own rows.
import type { ThingSettingsProps } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { AutomationKind } from "./contract.ts";
import { Detail } from "./detail.tsx";
import { useWords } from "./words.ts";

export const SETTINGS_READ = ["automation"] as const;

export function AutomationSettings({
	held,
	readOnly,
	thing,
	workspace,
}: ThingSettingsProps<typeof AutomationKind, typeof SETTINGS_READ>) {
	const { trigger } = useWords();
	const [editing, setEditing] = useState(false);
	const { automation } = held.data;
	if (automation === null) return null;
	return (
		<Detail
			automation={automation}
			edit={readOnly ? undefined : held.can.edit}
			editing={editing}
			name={trigger(automation)}
			onEditing={setEditing}
			// Apart from what is being written of it on the page, which has its name too.
			thing={`settings:${thing}`}
			workspace={workspace}
		/>
	);
}
