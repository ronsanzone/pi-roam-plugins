// One choice of many in the studio's bar and forms: Elanor's dropdown with its label inside.

import { Dropdown } from "@earendil-works/elanor-react";

export function Pick(props: {
	readonly label: string;
	/** `null`: none yet. */
	readonly value: string | null;
	readonly options: readonly { readonly value: string; readonly label: string }[];
	readonly onPick: (value: string) => void;
}) {
	const { label, value, options, onPick } = props;
	return (
		<Dropdown.Root<string>
			items={options}
			onValueChange={(next) => {
				if (next !== null) onPick(next);
			}}
			value={value}
		>
			<Dropdown.Trigger aria-label={label} title={label}>
				<Dropdown.Value placeholder={label} />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{options.map((option) => (
								<Dropdown.Item key={option.value} value={option.value}>
									<Dropdown.ItemText>{option.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
