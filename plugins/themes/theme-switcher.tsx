// "Change Theme…" and "Change Paper…" (the command menu's, or a key a person gives them): the pairs, and a theme alone of
// the appearance showing; or the papers of the light theme.
// The page wears the highlighted one at once; Enter or a press keeps it, and every other way out gives the page back. A
// window of its own, not a page of the command menu: that one tells no page what is highlighted, and dims the page the
// theme should be judged on. On a phone it is a drawer under the page, where a tap tries a theme on and a button keeps it.

import { Button, Drawer, Modal } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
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
import { dressed, type Look, tryOn, useLook, wears } from "./look.tsx";
import { messages } from "./messages.ts";
import { themesPlugin } from "./plugin.ts";
import { nextSkin } from "./skins.ts";
import { Dots, Sheet } from "./theme-card.tsx";
import { type Appearance, isPair, sideOf, type ThemeData, themeOf, WEARABLES } from "./themes/catalogue.ts";
import { laidOn, onPaper, papersFor } from "./themes/papers.ts";
import styles from "./themes.module.css";
import { nextWidth } from "./widths.ts";

export const ChangeTheme: Command = {
	id: themesPlugin.id("change-theme"),
	title: messages.message("changeTheme"),
	searchTerms: [messages.message("changeThemeTerm")],
	icon: ThemesIcon,
};

export const ChangePaper: Command = {
	id: themesPlugin.id("change-paper"),
	title: messages.message("changePaper"),
	searchTerms: [messages.message("changePaperTerm")],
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

/** Goes to the next text width (`widths.ts`), the first after the last. */
export const SwitchTextWidth: Command = {
	id: themesPlugin.id("switch-text-width"),
	title: messages.message("switchTextWidth"),
	searchTerms: [messages.message("switchTextWidthTerm")],
	icon: ThemesIcon,
};

const THEME = "change-theme";
const PAPER = "change-paper";

/** Handles the commands from every page, and draws the switcher while it is open. */
export function SwitcherHold() {
	const look = useLook();
	const sheet = useSheet();
	const action = useAction();
	useCommand(ChangeTheme, () => sheet.open(THEME, { ended: () => tryOn(undefined) }));
	useCommand(ChangePaper, () => sheet.open(PAPER, { ended: () => tryOn(undefined) }));
	useCommand(SwitchAppearance, async () => {
		const saved = await action.run((ctx) => look.setMode(look.shown === "dark" ? "light" : "dark", ctx));
		// The command menu says why a command failed.
		if (saved.kind === "failed") throw new Error(saved.error);
	});
	useCommand(SwitchLook, async () => {
		const saved = await action.run((ctx) => look.setSkin(nextSkin(look.skin), ctx));
		if (saved.kind === "failed") throw new Error(saved.error);
	});
	useCommand(SwitchTextWidth, async () => {
		const saved = await action.run((ctx) => look.setWidth(nextWidth(look.width), ctx));
		if (saved.kind === "failed") throw new Error(saved.error);
	});
	if (sheet.isOpen(THEME))
		return <Switcher close={sheet.close} key={THEME} look={look} offers={themes} title="themes" />;
	if (sheet.isOpen(PAPER))
		return <Switcher close={sheet.close} key={PAPER} look={look} offers={papers} title="paper" />;
	return null;
}

/** One row to choose. */
type Offer = {
	readonly id: string;
	readonly name: string;
	readonly note?: string;
	/** What the page tries on for it. */
	readonly theme: ThemeData;
	readonly worn: boolean;
	readonly choose: (ctx: Context) => Promise<void>;
};
type Words = ReturnType<typeof messages.in>;
type Offers = (look: Look, appearance: Appearance, t: Words) => readonly Offer[];

const themes: Offers = (look, appearance, t) =>
	WEARABLES.filter((one) => sideOf(one, appearance).appearance === appearance).map((one) => ({
		id: one.id,
		name: one.name,
		...(isPair(one) && { note: t("bothSides") }),
		theme: laidOn(sideOf(one, appearance), look.papers),
		worn: wears(look, one),
		choose: (ctx) => look.choose(one, ctx),
	}));

const papers: Offers = (look, _appearance, t) => {
	const inks = themeOf(look.light);
	return papersFor(inks).map((paper) => ({
		id: paper,
		name: t("paperName", paper),
		theme: onPaper(inks, paper),
		worn: onPaper(inks, paper) === dressed(look, "light"),
		choose: (ctx) => look.setPaper(paper, ctx),
	}));
};

type SwitcherProps = {
	readonly look: Look;
	readonly close: () => void;
	readonly offers: Offers;
	readonly title: "themes" | "paper";
};

function Switcher(props: SwitcherProps) {
	const { close, title } = props;
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const scope = useOverlayCommandScope();
	const list = useRef<HTMLDivElement>(null);
	const popup = {
		"aria-label": t(title),
		"data-themes-switcher": "",
		initialFocus: list,
		ref: scope.ref,
	};
	const onOpenChange = (open: boolean) => {
		if (!open) close();
	};
	const content = (
		<CommandScopeProvider scope={scope}>
			<Choices {...props} list={list} narrow={narrow} />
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

function Choices(props: SwitcherProps & { readonly narrow: boolean; readonly list: RefObject<HTMLDivElement | null> }) {
	const { look, close, offers, title, narrow, list } = props;
	const { t } = useMessages(messages);
	const action = useAction();
	const id = useId();
	// The themes offered stay those of the appearance it opened in, whatever the device does meanwhile.
	const [appearance] = useState(look.shown);
	const offered = offers(look, appearance, t);
	const current = dressed(look, title === "paper" ? "light" : appearance);
	const [chosen, highlight] = useState(() => (offered.find(({ theme }) => theme === current) ?? offered[0]!).id);
	const highlighted = offered.find(({ id }) => id === chosen) ?? offered[0]!;
	const tried = highlighted.theme;
	useLayoutEffect(() => tryOn(tried === current ? undefined : tried), [tried, current]);
	const note = title === "themes" ? null : !look.tint ? "paperNeedsTint" : appearance === "dark" ? "paperByDay" : null;

	const choose = async (offer: Offer) => {
		if (offer.worn) return close();
		const saved = await action.run(offer.choose);
		if (saved.kind === "done") close();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		const by = { ArrowDown: 1, ArrowUp: offered.length - 1 }[event.key];
		if (event.key === "Enter") void choose(highlighted);
		else if (by !== undefined) highlight(offered[(offered.indexOf(highlighted) + by) % offered.length]!.id);
		else return;
		event.preventDefault();
	};
	return (
		<>
			<div
				aria-activedescendant={`${id}-${highlighted.id}`}
				aria-label={t(title)}
				className={styles.rows}
				onKeyDown={onKeyDown}
				ref={list}
				role="listbox"
				tabIndex={0}
			>
				{offered.map((offer) => (
					// biome-ignore lint/a11y/useKeyWithClickEvents: the list keeps the focus and handles the keys.
					<div
						aria-selected={offer === highlighted}
						className={styles.row}
						data-theme={offer.id}
						id={`${id}-${offer.id}`}
						key={offer.id}
						onClick={() => (narrow ? highlight(offer.id) : void choose(offer))}
						// Moved, not entered: a list opening under a still pointer must not change the choice.
						onPointerMove={(event) => {
							if (event.pointerType === "mouse") highlight(offer.id);
						}}
						role="option"
						tabIndex={-1}
					>
						{title === "paper" ? <Sheet theme={offer.theme} /> : <Dots theme={offer.theme} />}
						<span className={styles.rowName}>{offer.name}</span>
						{offer.note === undefined ? null : <small>{offer.note}</small>}
						{offer.worn ? <CheckIcon /> : null}
					</div>
				))}
			</div>
			{note === null ? null : <p className={styles.note}>{t(note)}</p>}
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
