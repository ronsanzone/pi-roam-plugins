// One choice of many in the studio: Elanor's dropdown, its label inside the trigger and its options in named groups.

import { Dropdown } from "@earendil-works/elanor-react";

export type PickGroup = {
	readonly label: string;
	readonly options: readonly { readonly value: string; readonly label: string }[];
};

export function Pick(props: {
	readonly label: string;
	/** `null`: none yet. */
	readonly value: string | null;
	readonly groups: readonly PickGroup[];
	readonly onPick: (value: string) => void;
}) {
	const { label, value, groups, onPick } = props;
	return (
		<Dropdown.Root<string>
			items={groups.flatMap(({ options }) => options)}
			onValueChange={(next) => {
				if (next !== null) onPick(next);
			}}
			value={value}
		>
			<Dropdown.Trigger data-themes-pick="">
				<Dropdown.Prefix>{label}</Dropdown.Prefix>
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{groups.map((group) =>
								group.options.length === 0 ? null : (
									<Dropdown.Group key={group.label}>
										<Dropdown.GroupLabel>{group.label}</Dropdown.GroupLabel>
										{group.options.map((option) => (
											<Dropdown.Item key={option.value} value={option.value}>
												<Dropdown.ItemText>{option.label}</Dropdown.ItemText>
												<Dropdown.ItemIndicator />
											</Dropdown.Item>
										))}
									</Dropdown.Group>
								),
							)}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
