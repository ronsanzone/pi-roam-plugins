// An icon button whose tooltip says its name and its key, as Pi's Search button does.
import {
	IconButton,
	type IconButtonProps,
	KeyboardKey,
	KeyboardShortcut,
	Stack,
	Tooltip,
} from "@earendil-works/elanor-react";
import { type Command, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { appleDevice, bindingsOf, Commands, KeyRules, stepParts } from "@earendil-works/pi-roam/v1/web/kit";
import { Fragment, type ReactElement, type ReactNode } from "react";

export function KeyedButton({
	label,
	command,
	more,
	render,
	...props
}: Omit<IconButtonProps, "aria-label" | "render"> & {
	readonly label: string;
	readonly command: Command;
	/** Said after the key. */
	readonly more?: ReactNode;
	/** Wraps the button, for one that opens a menu. */
	readonly render?: (button: ReactElement) => ReactElement;
}) {
	const button = (
		<IconButton
			{...props}
			aria-label={label}
			hierarchy="tertiary"
			// The caret stays in the message being written.
			onMouseDown={(event) => event.preventDefault()}
		/>
	);
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={render === undefined ? button : render(button)} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="bottom">
					<Tooltip.Popup data-panes-tip="">
						<Stack align="center" direction="row" gap="small">
							{label}
							<Keys command={command} />
							{more}
						</Stack>
					</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** The person's own key where they set one, else Pi's. */
function Keys({ command }: { readonly command: Command }) {
	const apple = appleDevice();
	const first = bindingsOf(useRegistry(Commands), useRegistry(KeyRules), apple).byCommand.get(command.id)?.[0];
	if (first === undefined) return null;
	return (
		<KeyboardShortcut>
			{first.steps.map((step, at) => {
				const { modifiers, key, separator } = stepParts(step, apple);
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: the steps of one key, fixed
					<Fragment key={at}>
						{modifiers.map((each) => (
							<Fragment key={each}>
								<KeyboardKey>{each}</KeyboardKey>
								{separator}
							</Fragment>
						))}
						<KeyboardKey>{key}</KeyboardKey>
					</Fragment>
				);
			})}
		</KeyboardShortcut>
	);
}
