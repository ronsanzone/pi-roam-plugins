// "Change Theme…" (the command menu's, or a key a person gives it): the pairs and the themes of the appearance showing.
// The page wears the highlighted theme at once; Enter or a press keeps it, and every other way out gives
// the page back. A window of its own, not a page of the command menu: that one tells no page what is highlighted, and
// dims the page the theme should be judged on. On a phone it is a drawer under the page, where a tap tries a theme on and
// a button keeps it.

import { Button, Drawer, Modal } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	type Command,
	ErrorLine,
	useAction,
	useCommand,
	useMessages,
	useNarrowViewport,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { CommandScopeProvider, useOverlayCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { type KeyboardEvent, type RefObject, useId, useLayoutEffect, useRef, useState } from "react";
import { ThemesIcon } from "./icon.tsx";
import { type Look, tryOn, useLook, wears } from "./look.tsx";
import { messages } from "./messages.ts";
import { themesPlugin } from "./plugin.ts";
import { nextSkin } from "./skins.ts";
import { Dots } from "./theme-card.tsx";
import { isPair, PAIRS, sideOf, themeOf, themesOf, type Wearable } from "./themes/catalogue.ts";
import styles from "./themes.module.css";

export const ChangeTheme: Command = {
	id: themesPlugin.id("change-theme"),
	title: messages.message("changeTheme"),
	searchTerms: [messages.message("changeThemeTerm")],
	icon: ThemesIcon,
};

export const SwitchAppearance: Command = {
	id: themesPlugin.id("switch-appearance"),
	title: messages.message("switchAppearance"),
	searchTerms: [messages.message("switchAppearanceTerm")],
	icon: ThemesIcon,
};

/** Goes to the next look (`skins.ts`), the first after the last. */
export const SwitchLook: Command = {
	id: themesPlugin.id("switch-look"),
	title: messages.message("switchLook"),
	searchTerms: [messages.message("switchLookTerm")],
	icon: ThemesIcon,
};

const SHEET = "change-theme";

/** Handles the three commands from every page, and draws the switcher while it is open. */
export function SwitcherHold() {
	const look = useLook();
	const sheet = useSheet();
	const action = useAction();
	useCommand(ChangeTheme, () => sheet.open(SHEET, { ended: () => tryOn(undefined) }));
	useCommand(SwitchAppearance, async () => {
		const saved = await action.run((ctx) => look.setMode(look.shown === "dark" ? "light" : "dark", ctx));
		// The command menu says why a command failed.
		if (saved.kind === "failed") throw new Error(saved.error);
	});
	useCommand(SwitchLook, async () => {
		const saved = await action.run((ctx) => look.setSkin(nextSkin(look.skin), ctx));
		if (saved.kind === "failed") throw new Error(saved.error);
	});
	return sheet.isOpen(SHEET) ? <Switcher close={sheet.close} look={look} /> : null;
}

function Switcher({ look, close }: { readonly look: Look; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const scope = useOverlayCommandScope();
	const list = useRef<HTMLDivElement>(null);
	const popup = {
		"aria-label": t("selectTheme"),
		"data-themes-switcher": "",
		initialFocus: list,
		ref: scope.ref,
	};
	const onOpenChange = (open: boolean) => {
		if (!open) close();
	};
	const content = (
		<CommandScopeProvider scope={scope}>
			<Choices close={close} list={list} look={look} narrow={narrow} />
		</CommandScopeProvider>
	);
	// No backdrop in either: the page behind is what is being chosen.
	return narrow ? (
		<Drawer.Root onOpenChange={onOpenChange} open>
			<Drawer.Portal>
				<Drawer.Viewport>
					<Drawer.Popup {...popup} className={styles.drawer}>
						{content}
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	) : (
		<Modal.Root onOpenChange={onOpenChange} open>
			<Modal.Portal>
				<Modal.Viewport className={styles.switcherPlace}>
					<Modal.Popup {...popup} className={styles.switcher}>
						{content}
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

function Choices(props: {
	readonly look: Look;
	readonly close: () => void;
	readonly narrow: boolean;
	readonly list: RefObject<HTMLDivElement | null>;
}) {
	const { look, close, narrow, list } = props;
	const { t } = useMessages(messages);
	const action = useAction();
	const id = useId();
	// The themes offered stay those of the appearance it opened in, whatever the device does meanwhile.
	const [appearance] = useState(look.shown);
	const offered: readonly Wearable[] = [...PAIRS, ...themesOf[appearance]];
	const current = themeOf(look[appearance]);
	const [highlighted, setHighlighted] = useState<Wearable>(PAIRS.find((pair) => wears(look, pair)) ?? current);
	const tried = sideOf(highlighted, appearance);
	useLayoutEffect(() => tryOn(tried === current ? undefined : tried), [tried, current]);

	const choose = async (theme: Wearable) => {
		if (wears(look, theme)) return close();
		const saved = await action.run((ctx) => look.choose(theme, ctx));
		if (saved.kind === "done") close();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		const by = { ArrowDown: 1, ArrowUp: offered.length - 1 }[event.key];
		if (event.key === "Enter") void choose(highlighted);
		else if (by !== undefined) setHighlighted(offered[(offered.indexOf(highlighted) + by) % offered.length]!);
		else return;
		event.preventDefault();
	};
	return (
		<>
			<div
				aria-activedescendant={`${id}-${highlighted.id}`}
				aria-label={t("selectTheme")}
				className={styles.rows}
				onKeyDown={onKeyDown}
				ref={list}
				role="listbox"
				tabIndex={0}
			>
				{offered.map((theme) => (
					// biome-ignore lint/a11y/useKeyWithClickEvents: the list keeps the focus and handles the keys.
					<div
						aria-selected={theme === highlighted}
						className={styles.row}
						data-theme={theme.id}
						id={`${id}-${theme.id}`}
						key={theme.id}
						onClick={() => (narrow ? setHighlighted(theme) : void choose(theme))}
						// Moved, not entered: a list opening under a still pointer must not change the choice.
						onPointerMove={(event) => {
							if (event.pointerType === "mouse") setHighlighted(theme);
						}}
						role="option"
						tabIndex={-1}
					>
						<Dots theme={sideOf(theme, appearance)} />
						<span className={styles.rowName}>{theme.name}</span>
						{isPair(theme) ? <small>{t("bothSides")}</small> : null}
						{wears(look, theme) ? <CheckIcon /> : null}
					</div>
				))}
			</div>
			<ErrorLine text={action.error} />
			{narrow ? (
				<div className={styles.actions}>
					<Button hierarchy="secondary" onClick={close}>
						{t("cancel")}
					</Button>
					<Button data-themes-use="" onClick={() => choose(highlighted)} pending={action.pending}>
						{t("use", highlighted.name)}
					</Button>
				</div>
			) : null}
		</>
	);
}
