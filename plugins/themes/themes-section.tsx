// Themes in the person's settings, as Rex lays them out: the colour scheme (Pi's own Theme preference), the look, whether
// the theme tints the interface, and a strip of cards for each appearance. A card pointed at or reached with the arrow keys is
// tried on while its appearance shows; a press or Enter keeps it, leaving gives the page back as it was.

import { ErrorLine, RowHeading, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type CSSProperties,
	Fragment,
	type KeyboardEvent,
	type PointerEvent,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { Mode } from "./first-paint.ts";
import { type Look, tryOn, useLook } from "./look.tsx";
import { messages } from "./messages.ts";
import { tokensOf } from "./page-colors.ts";
import { SKINS, type Skin } from "./skins.ts";
import { ThemeCard } from "./theme-card.tsx";
import { type Appearance, groupOf, type ThemeData, themeOf, themesOf } from "./themes/catalogue.ts";
import styles from "./themes.module.css";
import { PI_NEUTRALS, PREFIX, SIDEBAR } from "./tokens.ts";

export function ThemesSection() {
	const look = useLook();
	const { t } = useMessages(messages);
	const tint = useAction();
	useEffect(() => () => tryOn(undefined), []);
	return (
		<div className={styles.section} data-themes="">
			<ModePicker look={look} />
			<SkinPicker look={look} />
			<div>
				<RowList>
					<SwitchRow
						checked={look.tint}
						data={{ "data-themes-tint": "" }}
						description={t("tintMeans")}
						disabled={tint.pending}
						label={t("tint")}
						onChange={(on) => tint.run((ctx) => look.setTint(on, ctx))}
					/>
				</RowList>
				<ErrorLine text={tint.error} />
			</div>
			<ThemeStrip appearance="light" look={look} />
			<ThemeStrip appearance="dark" look={look} />
		</div>
	);
}

const MODES: readonly Mode[] = ["system", "light", "dark"];

/** Auto, Light or Dark, each a small window of Pi in the theme it would show. */
function ModePicker({ look }: { readonly look: Look }) {
	const { t } = useMessages(messages);
	const name = useId();
	const action = useAction();
	return (
		<fieldset className={styles.modes}>
			<legend>
				<RowHeading>{t("colorScheme")}</RowHeading>
			</legend>
			{MODES.map((mode) => (
				<label className={styles.mode} key={mode}>
					<input
						checked={look.mode === mode}
						data-themes-mode={mode}
						name={name}
						onChange={() => action.overlap((ctx) => look.setMode(mode, ctx))}
						type="radio"
					/>
					<span aria-hidden="true" className={styles.preview}>
						{mode === "dark" ? null : <Window look={look} appearance="light" />}
						{mode === "light" ? null : <Window look={look} appearance="dark" half={mode === "system"} />}
					</span>
					{t(mode)}
				</label>
			))}
			<ErrorLine text={action.error} />
		</fieldset>
	);
}

/** Original, Ledger or Threads, each a small window of Pi shaped that way, in the theme showing. */
function SkinPicker({ look }: { readonly look: Look }) {
	const { t } = useMessages(messages);
	const name = useId();
	const action = useAction();
	return (
		<fieldset className={styles.modes}>
			<legend>
				<RowHeading>{t("look")}</RowHeading>
				<p className={styles.means}>{t("lookMeans")}</p>
			</legend>
			{SKINS.map((skin) => (
				<label className={styles.mode} key={skin}>
					<input
						checked={look.skin === skin}
						data-themes-skin={skin}
						name={name}
						onChange={() => action.overlap((ctx) => look.setSkin(skin, ctx))}
						type="radio"
					/>
					<span aria-hidden="true" className={styles.preview}>
						<Window appearance={look.shown} look={look} skin={skin} />
					</span>
					{t(skin)}
				</label>
			))}
			<ErrorLine text={action.error} />
		</fieldset>
	);
}

/**
 * Pi's window in small, in the look `appearance` has; `half`: its end half, over the other one; `skin`: shaped as that
 * look, where the window stands for one.
 */
function Window(props: {
	readonly look: Look;
	readonly appearance: Appearance;
	readonly half?: boolean;
	readonly skin?: Skin;
}) {
	const { look, appearance } = props;
	const tokens = tokensOf(look[appearance], look.tint);
	// Without the tint these stay Pi's own, which the page's own appearance can't show for the other one.
	const own = PI_NEUTRALS[appearance];
	const neutrals = {
		[`${PREFIX}background-canvas`]: own.background,
		[`${PREFIX}background-fill-secondary`]: own.fill,
		[`${PREFIX}text-primary`]: own.foreground,
	};
	return (
		<span
			className={styles.window}
			data-appearance={appearance}
			data-half={props.half === true ? "" : undefined}
			data-skin={props.skin}
			style={{ ...neutrals, ...tokens, "--rail": tokens[SIDEBAR] } as CSSProperties}
		>
			<span />
			<span>
				<i />
				<i />
				<b />
			</span>
		</span>
	);
}

/** How long the pointer rests on a card before the page tries it on: crossing the strip changes nothing. */
const REST_MS = 140;

/** One appearance's themes, in a row that scrolls sideways: a listbox, one stop of the Tab key. */
function ThemeStrip({ appearance, look }: { readonly appearance: Appearance; readonly look: Look }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const heading = useId();
	const themes = themesOf[appearance];
	const current = themeOf(look[appearance]);
	const active = look.shown === appearance;
	const [focused, setFocused] = useState<ThemeData | undefined>(undefined);
	const list = useRef<HTMLDivElement>(null);
	const rest = useRef<ReturnType<typeof setTimeout>>(undefined);

	// The chosen card is in view as the strip opens, without moving the page around it.
	useLayoutEffect(() => {
		const strip = list.current;
		const card = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
		if (strip && card) strip.scrollLeft = card.offsetLeft - (strip.clientWidth - card.clientWidth) / 2;
	}, []);
	useEffect(() => () => clearTimeout(rest.current), []);

	const tryHere = (theme: ThemeData | undefined) => {
		clearTimeout(rest.current);
		if (active) tryOn(theme);
	};
	const pointAt = (theme: ThemeData) => (event: PointerEvent) => {
		if (event.pointerType !== "mouse") return;
		clearTimeout(rest.current);
		rest.current = setTimeout(() => tryHere(theme), REST_MS);
	};
	const choose = (theme: ThemeData) => {
		clearTimeout(rest.current);
		void action.overlap((ctx) => look.choose(theme, ctx));
	};
	const onKeyDown = (event: KeyboardEvent) => {
		const at = themes.indexOf(focused ?? current);
		const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: themes.length - 1 }[event.key];
		if (event.key === "Enter" || event.key === " ") choose(themes[at]!);
		else if (to !== undefined) list.current?.querySelectorAll<HTMLElement>('[role="option"]')[to]?.focus();
		else return;
		event.preventDefault();
	};
	return (
		<section>
			<div className={styles.stripHead} id={heading}>
				<RowHeading>{t(appearance === "light" ? "lightMode" : "darkMode")}</RowHeading>
				{active ? <span className={styles.active}>— {t("active")}</span> : null}
			</div>
			<div
				aria-labelledby={heading}
				aria-orientation="horizontal"
				className={styles.strip}
				data-themes-strip={appearance}
				onBlur={(event) => {
					if (event.currentTarget.contains(event.relatedTarget)) return;
					setFocused(undefined);
					tryHere(undefined);
				}}
				onKeyDown={onKeyDown}
				onPointerLeave={() => tryHere(undefined)}
				ref={list}
				role="listbox"
				tabIndex={-1}
			>
				{themes.map((theme, at) => {
					const group = groupOf(theme);
					const starts = at === 0 || groupOf(themes[at - 1]!) !== group;
					return (
						<Fragment key={theme.id}>
							{starts && at > 0 ? <span aria-hidden="true" className={styles.divider} /> : null}
							{/* biome-ignore lint/a11y/useKeyWithClickEvents: the listbox handles the keys of every option. */}
							<div
								aria-selected={theme === current}
								className={styles.option}
								data-group={starts ? t(group) : undefined}
								data-theme={theme.id}
								onClick={() => choose(theme)}
								onFocus={(event) => {
									setFocused(theme);
									// A press focuses too, and chooses at once: only the keyboard's focus tries on.
									if (event.currentTarget.matches(":focus-visible")) tryHere(theme);
								}}
								onPointerEnter={pointAt(theme)}
								role="option"
								tabIndex={theme === (focused ?? current) ? 0 : -1}
							>
								<ThemeCard theme={theme} />
								<span className={styles.name}>{theme.name}</span>
							</div>
						</Fragment>
					);
				})}
			</div>
			<ErrorLine text={action.error} />
		</section>
	);
}
