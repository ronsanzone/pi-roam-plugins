// "Change Theme…" (the command menu's, or a key a person gives it): a field, the pairs and the themes of the appearance
// showing, as Rex's switcher. The page wears the highlighted theme at once; Enter or a press keeps it, and every other way out gives
// the page back. A window of its own, not a page of the command menu: that one tells no page what is highlighted, and
// dims the page the theme should be judged on. On a phone it is a drawer under the page, where a tap tries a theme on and
// a button keeps it.

import { Button, Drawer, Modal, Search } from "@earendil-works/elanor-react";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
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
import { type KeyboardEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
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

/** `themes` that match `query`, the best first; all of them, in their order, for an empty one. */
export function matching<T extends Wearable>(themes: readonly T[], query: string): readonly T[] {
	return themes
		.map((theme) => ({ theme, score: rankLabel(query, theme.name) }))
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score)
		.map(({ theme }) => theme);
}

/** How many rows Page Up and Page Down go. */
const PAGE = 8;

function Switcher({ look, close }: { readonly look: Look; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const scope = useOverlayCommandScope();
	const field = useRef<HTMLInputElement>(null);
	const popup = {
		"aria-label": t("selectTheme"),
		"data-themes-switcher": "",
		// On a phone the field would bring the keyboard up over the page the theme is tried on.
		initialFocus: narrow ? undefined : field,
		ref: scope.ref,
	};
	const onOpenChange = (open: boolean) => {
		if (!open) close();
	};
	const content = (
		<CommandScopeProvider scope={scope}>
			<Choices close={close} field={field} look={look} narrow={narrow} />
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
	readonly field: React.RefObject<HTMLInputElement | null>;
}) {
	const { look, close, narrow, field } = props;
	const { t } = useMessages(messages);
	const action = useAction();
	const id = useId();
	const list = useRef<HTMLDivElement>(null);
	// The themes offered stay those of the appearance it opened in, whatever the device does meanwhile.
	const [appearance] = useState(look.shown);
	const offered = useMemo<readonly Wearable[]>(() => [...PAIRS, ...themesOf[appearance]], [appearance]);
	const current = themeOf(look[appearance]);
	const [query, setQuery] = useState("");
	const [picked, setPicked] = useState<Wearable>(PAIRS.find((pair) => wears(look, pair)) ?? current);
	const found = useMemo(() => matching(offered, query), [offered, query]);
	const highlighted = found.includes(picked) ? picked : found[0];

	const tried = highlighted === undefined ? undefined : sideOf(highlighted, appearance);
	useLayoutEffect(() => tryOn(tried === current ? undefined : tried), [tried, current]);
	const shown = highlighted?.id;
	useLayoutEffect(() => {
		if (shown !== undefined)
			list.current?.querySelector(`[data-theme="${shown}"]`)?.scrollIntoView({ block: "nearest" });
	}, [shown]);

	const choose = async (theme: Wearable | undefined) => {
		if (theme === undefined) return;
		if (wears(look, theme)) return close();
		const saved = await action.run((ctx) => look.choose(theme, ctx));
		if (saved.kind === "done") close();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.nativeEvent.isComposing) return;
		const at = highlighted === undefined ? -1 : found.indexOf(highlighted);
		const last = found.length - 1;
		const to = {
			ArrowDown: at === last ? 0 : at + 1,
			ArrowUp: at <= 0 ? last : at - 1,
			PageDown: Math.min(last, at + PAGE),
			PageUp: Math.max(0, at - PAGE),
		}[event.key];
		if (event.key === "Enter") void choose(highlighted);
		else if (to !== undefined) setPicked(found[to] ?? picked);
		else return;
		event.preventDefault();
	};
	return (
		<>
			<Search
				aria-activedescendant={shown === undefined ? undefined : `${id}-${shown}`}
				aria-autocomplete="list"
				aria-controls={id}
				aria-expanded
				aria-label={t("selectTheme")}
				autoComplete="off"
				onChange={(event) => {
					setQuery(event.target.value);
					// Typing starts from the best match again; an emptied field, from the theme in use.
					const best = matching(offered, event.target.value)[0];
					setPicked(event.target.value.trim() === "" || best === undefined ? current : best);
				}}
				onKeyDown={onKeyDown}
				placeholder={t("selectTheme")}
				ref={field}
				role="combobox"
				type="text"
				value={query}
			/>
			<div aria-label={t("themes")} className={styles.rows} id={id} ref={list} role="listbox">
				{found.map((theme) => (
					// biome-ignore lint/a11y/useKeyWithClickEvents: the field keeps the focus and handles the list's keys.
					<div
						aria-selected={theme === highlighted}
						className={styles.row}
						data-theme={theme.id}
						id={`${id}-${theme.id}`}
						key={theme.id}
						onClick={() => (narrow ? setPicked(theme) : void choose(theme))}
						// Moved, not entered: a list scrolling under a still pointer must not change the choice.
						onPointerMove={(event) => {
							if (event.pointerType === "mouse") setPicked(theme);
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
				{found.length === 0 ? <p className={styles.none}>{t("noMatch")}</p> : null}
			</div>
			<ErrorLine text={action.error} />
			{narrow ? (
				<div className={styles.actions}>
					<Button hierarchy="secondary" onClick={close}>
						{t("cancel")}
					</Button>
					<Button
						data-themes-use=""
						disabled={highlighted === undefined}
						onClick={() => choose(highlighted)}
						pending={action.pending}
					>
						{t("use", (highlighted ?? current).name)}
					</Button>
				</div>
			) : null}
		</>
	);
}
