// Themes in the person's settings: the pairs, the colour scheme (Pi's own Theme preference), the look, whether the theme
// tints the interface, and the themes of each appearance. A card pointed at or reached with the keyboard is tried on while
// its appearance shows; a press keeps it, leaving gives the page back as it was.

import { ErrorLine, RowHeading, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from "react";
import type { Mode } from "./first-paint.ts";
import { type Look, tryOn, useLook, wears } from "./look.tsx";
import { messages } from "./messages.ts";
import { tokensOf } from "./page-colors.ts";
import { SKINS, type Skin } from "./skins.ts";
import { ThemeCard } from "./theme-card.tsx";
import { type Appearance, PAIRS, sideOf, themesOf, type Wearable } from "./themes/catalogue.ts";
import styles from "./themes.module.css";
import { PI_NEUTRALS, PREFIX, SIDEBAR } from "./tokens.ts";

export function ThemesSection() {
	const look = useLook();
	const { t } = useMessages(messages);
	const tint = useAction();
	useEffect(() => () => tryOn(undefined), []);
	return (
		<div className={styles.section} data-themes="">
			<Pairs look={look} />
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
			<Side appearance="light" look={look} />
			<Side appearance="dark" look={look} />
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

/** The looks, each a small window of Pi shaped that way, in the theme showing. */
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
			<p className={styles.lookNote}>{t("yohakuMeans")}</p>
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

/** How long the pointer rests on a card before the page tries it on: crossing the cards changes nothing. */
const REST_MS = 140;

/** The pairs, each both its sides in one card: a press puts on the two. */
function Pairs({ look }: { readonly look: Look }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const heading = useId();
	return (
		<section aria-labelledby={heading}>
			<div id={heading}>
				<RowHeading>{t("pairs")}</RowHeading>
			</div>
			<p className={styles.means}>{t("pairsMean")}</p>
			<div className={styles.pairs}>
				{PAIRS.map((pair) => (
					<Card action={action} key={pair.id} look={look} one={pair}>
						<span className={styles.sides}>
							<ThemeCard theme={pair.light} />
							<ThemeCard theme={pair.dark} />
						</span>
						<span className={styles.pairName}>
							{pair.name}
							<small>{t(pair.season)}</small>
						</span>
						<span>{t(pair.means)}</span>
					</Card>
				))}
			</div>
			<ErrorLine text={action.error} />
		</section>
	);
}

/** One appearance's themes, to choose apart from the other's. */
function Side({ appearance, look }: { readonly appearance: Appearance; readonly look: Look }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const heading = useId();
	return (
		<section aria-labelledby={heading}>
			<div className={styles.sideHead} id={heading}>
				<RowHeading>{t(appearance === "light" ? "lightMode" : "darkMode")}</RowHeading>
				{look.shown === appearance ? <span className={styles.active}>— {t("active")}</span> : null}
			</div>
			<div className={styles.themes}>
				{themesOf[appearance].map((theme) => (
					<Card action={action} key={theme.id} look={look} one={theme}>
						<ThemeCard theme={theme} />
						<span className={styles.name}>{theme.name}</span>
					</Card>
				))}
			</div>
			<ErrorLine text={action.error} />
		</section>
	);
}

/** A pair or a theme to press. The page tries it on while the pointer rests on it or the keyboard is there. */
function Card(props: {
	readonly one: Wearable;
	readonly look: Look;
	readonly action: ReturnType<typeof useAction>;
	readonly children: ReactNode;
}) {
	const { one, look, action, children } = props;
	const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(rest.current), []);
	const theme = sideOf(one, look.shown);
	const leave = () => {
		clearTimeout(rest.current);
		tryOn(undefined);
	};
	return (
		<button
			aria-pressed={wears(look, one)}
			className={styles.option}
			data-theme={one.id}
			onBlur={leave}
			onClick={() => {
				clearTimeout(rest.current);
				void action.overlap((ctx) => look.choose(one, ctx));
			}}
			onFocus={(event) => {
				// A press focuses too, and chooses at once: only the keyboard's focus tries on.
				if (event.currentTarget.matches(":focus-visible")) tryOn(theme);
			}}
			onPointerEnter={(event) => {
				if (event.pointerType !== "mouse") return;
				clearTimeout(rest.current);
				rest.current = setTimeout(() => tryOn(theme), REST_MS);
			}}
			onPointerLeave={leave}
			type="button"
		>
			{children}
		</button>
	);
}
