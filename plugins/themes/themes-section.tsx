// Themes in the person's settings: the pairs, the papers, the colour scheme (Pi's own Theme preference), the look, whether the theme
// tints the interface, and the themes of each appearance. A card pointed at or reached with the keyboard is tried on while
// its appearance shows; a press keeps it, leaving gives the page back as it was.

import type { Context } from "@earendil-works/pi-roam/v1";
import { ErrorLine, RowHeading, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from "react";
import type { Mode } from "./first-paint.ts";
import { dressed, type Look, tryOn, useLook, wears } from "./look.tsx";
import { messages } from "./messages.ts";
import { tokensOf } from "./page-colors.ts";
import { SKINS, type Skin } from "./skins.ts";
import { Sheet, ThemeCard } from "./theme-card.tsx";
import { type Appearance, PAIRS, sideOf, type ThemeData, themeOf, themesOf } from "./themes/catalogue.ts";
import { laidOn, onPaper, papersFor } from "./themes/papers.ts";
import styles from "./themes.module.css";
import { PI_NEUTRALS, PREFIX, SIDEBAR } from "./tokens.ts";
import { WIDTHS, type Width } from "./widths.ts";

export function ThemesSection() {
	const look = useLook();
	const { t } = useMessages(messages);
	const tint = useAction();
	useEffect(() => () => tryOn(undefined), []);
	return (
		<div className={styles.section} data-themes="">
			<Pairs look={look} />
			{/* Without the tint the page is Pi's own. */}
			{look.tint ? <Papers look={look} /> : null}
			<ModePicker look={look} />
			<SkinPicker look={look} />
			<WidthPicker look={look} />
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

const WIDTH_LABELS = {
	narrow: "widthNarrow",
	default: "widthDefault",
	wide: "widthWide",
	full: "widthFull",
} as const satisfies Record<Width, string>;

/** The desktop text widths, each a small window of Pi showing how wide the conversation runs. */
function WidthPicker({ look }: { readonly look: Look }) {
	const { t } = useMessages(messages);
	const name = useId();
	const action = useAction();
	return (
		<fieldset className={styles.modes}>
			<legend>
				<RowHeading>{t("textWidth")}</RowHeading>
				<p className={styles.means}>{t("textWidthMeans")}</p>
			</legend>
			{WIDTHS.map((width) => (
				<label className={styles.mode} key={width}>
					<input
						checked={look.width === width}
						data-themes-width={width}
						name={name}
						onChange={() => action.overlap((ctx) => look.setWidth(width, ctx))}
						type="radio"
					/>
					<span aria-hidden="true" className={styles.preview}>
						<Window appearance={look.shown} look={look} skin={look.skin} width={width} />
					</span>
					{t(WIDTH_LABELS[width])}
				</label>
			))}
			<ErrorLine text={action.error} />
		</fieldset>
	);
}

/**
 * Pi's window in small, in the look `appearance` has; `half`: its end half, over the other one; `skin`: shaped as that
 * look, where the window stands for one; `width`: with its column at that text width.
 */
function Window(props: {
	readonly look: Look;
	readonly appearance: Appearance;
	readonly half?: boolean;
	readonly skin?: Skin;
	readonly width?: Width;
}) {
	const { look, appearance } = props;
	const tokens = tokensOf(dressed(look, appearance), look.tint);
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
			data-width={props.width}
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
					<Card
						action={action}
						choose={(ctx) => look.choose(pair, ctx)}
						id={pair.id}
						key={pair.id}
						pressed={wears(look, pair)}
						theme={laidOn(sideOf(pair, look.shown), look.papers)}
					>
						<span className={styles.sides}>
							<ThemeCard theme={laidOn(pair.light, look.papers)} />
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

/** The papers, each a small page in the inks of the light theme worn. */
function Papers({ look }: { readonly look: Look }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const heading = useId();
	const inks = themeOf(look.light);
	const worn = dressed(look, "light");
	return (
		<section aria-labelledby={heading}>
			<div id={heading}>
				<RowHeading>{t("paper")}</RowHeading>
			</div>
			<p className={styles.means}>{t("paperMeans")}</p>
			<div className={styles.papers}>
				{papersFor(inks).map((paper) => {
					const theme = onPaper(inks, paper);
					return (
						<Card
							action={action}
							choose={(ctx) => look.setPaper(paper, ctx)}
							id={paper}
							key={paper}
							pressed={theme === worn}
							theme={theme}
						>
							<Sheet theme={theme} />
							<span className={styles.name}>{t("paperName", paper)}</span>
						</Card>
					);
				})}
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
					<Card
						action={action}
						choose={(ctx) => look.choose(theme, ctx)}
						id={theme.id}
						key={theme.id}
						pressed={wears(look, theme)}
						theme={laidOn(theme, look.papers)}
					>
						<ThemeCard theme={laidOn(theme, look.papers)} />
						<span className={styles.name}>{theme.name}</span>
					</Card>
				))}
			</div>
			<ErrorLine text={action.error} />
		</section>
	);
}

/** Something to press. The page tries on `theme` while the pointer rests here or the keyboard is there. */
function Card(props: {
	readonly id: string;
	readonly theme: ThemeData;
	readonly pressed: boolean;
	readonly choose: (ctx: Context) => Promise<void>;
	readonly action: ReturnType<typeof useAction>;
	readonly children: ReactNode;
}) {
	const { id, theme, pressed, choose, action, children } = props;
	const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(rest.current), []);
	const leave = () => {
		clearTimeout(rest.current);
		tryOn(undefined);
	};
	return (
		<button
			aria-pressed={pressed}
			className={styles.option}
			data-theme={id}
			onBlur={leave}
			onClick={() => {
				clearTimeout(rest.current);
				void action.overlap(choose);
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
