// A side's colours: the list a person picks one from, and the one picked: what they chose, what Pi draws in each place
// it uses it, and the background that made Pi change it.

import { Input } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useId, useMemo, useState } from "react";
import { COLOR_GROUPS, type ColorGroup, type ColorName, colorOf, isUnused } from "./colors.ts";
import { messages } from "./messages.ts";
import styles from "./studio.module.css";
import type { ThemeData } from "./themes/theme.ts";
import { mapTheme } from "./tokens.ts";

/** A colour as a small square, and in its lower corner another Pi draws for it; both stand beside it in words. */
function Swatch({ color, drawn = color }: { readonly color: string; readonly drawn?: string | undefined }) {
	return (
		<span
			aria-hidden="true"
			className={styles.swatch}
			style={{ "--color": color, "--drawn": drawn } as CSSProperties}
		/>
	);
}

const GROUPS = Object.entries(COLOR_GROUPS) as [ColorGroup, readonly ColorName[]][];

export function ColorList(props: {
	readonly theme: ThemeData;
	readonly name: ColorName;
	readonly onPick: (name: ColorName) => void;
	/** How many open comments a colour has. */
	readonly openOn: (name: ColorName) => number;
}) {
	const { theme, name, onPick, openOn } = props;
	const { t } = useMessages(messages);
	const radio = useId();
	const changed = useMemo(
		() => new Map(mapTheme(theme, true).corrections.map(({ source, to }) => [source, to])),
		[theme],
	);
	return (
		// One radio group: a single stop of the Tab key, the arrow keys going through every colour.
		<div aria-label={t("colors")} className={styles.colors} role="radiogroup">
			{GROUPS.map(([group, names]) => (
				<div className={styles.group} key={group}>
					<h3>{t(group)}</h3>
					{names.map((each) => {
						const comments = openOn(each);
						return (
							<label className={styles.color} key={each}>
								<input
									checked={each === name}
									data-themes-color={each}
									name={radio}
									onChange={() => onPick(each)}
									type="radio"
								/>
								<Swatch color={colorOf(theme, each)} drawn={changed.get(each)} />
								<span className={styles.colorName}>{t("colorName", each)}</span>
								{changed.has(each) ? (
									<span className={styles.hidden} data-themes-changed="">
										{t("changedMark")}
									</span>
								) : null}
								{comments === 0 ? null : (
									<span className={styles.count} title={t("commented", String(comments))}>
										<span aria-hidden="true">{comments}</span>
										<span className={styles.hidden}>{t("commented", String(comments))}</span>
									</span>
								)}
							</label>
						);
					})}
				</div>
			))}
		</div>
	);
}

export function ColorDetail(props: {
	readonly theme: ThemeData;
	readonly name: ColorName;
	/** `undefined`: read only. */
	readonly onChange: ((value: string) => void) | undefined;
}) {
	const { theme, name, onChange } = props;
	const { t } = useMessages(messages);
	const chosen = colorOf(theme, name);
	return (
		<section aria-label={t("colorName", name)} className={styles.detail} data-themes-detail={name}>
			<h3>{t("colorName", name)}</h3>
			<div className={styles.picker}>
				<input
					aria-label={t("pick")}
					disabled={onChange === undefined}
					onChange={(event) => onChange?.(event.target.value)}
					type="color"
					value={chosen}
				/>
				<HexField key={name} onChange={onChange} value={chosen} />
			</div>
			<h4>{t("whatPiDraws")}</h4>
			{isUnused(name, theme) ? (
				<p className={styles.note}>{t(name === "raised" ? "unusedRaised" : "unused")}</p>
			) : (
				<Uses chosen={chosen} name={name} theme={theme} />
			)}
		</section>
	);
}

/** Where Pi draws `name`: those it changed first, each with its reason; the rest in one line. */
function Uses({
	theme,
	name,
	chosen,
}: {
	readonly theme: ThemeData;
	readonly name: ColorName;
	readonly chosen: string;
}) {
	const { t } = useMessages(messages);
	const { checks, corrections } = useMemo(() => mapTheme(theme, true), [theme]);
	const uses = checks.filter(({ source }) => source === name);
	const reasonOf = (token: string) => corrections.find((each) => each.token === token);
	const changed = uses.filter(({ color }) => color !== chosen);
	const same = uses.filter(({ color }) => color === chosen);
	return (
		<>
			{changed.length === 0 ? null : (
				<ul className={styles.uses}>
					{changed.map(({ token, color }) => {
						const why = reasonOf(token);
						return (
							<li data-themes-use-of={token} key={token}>
								<Swatch color={color} />
								<span className={styles.useName}>{t("tokenName", token)}</span>
								<code>{color}</code>
								<small>
									{why === undefined
										? t("follows")
										: t(
												"because",
												t("surfaceName", why.forcedBy.name),
												why.before.toFixed(2),
												String(why.needed),
											)}
								</small>
							</li>
						);
					})}
				</ul>
			)}
			<p className={styles.note}>
				{same.length === 0
					? changed.length === 0
						? t("asChosen")
						: null
					: t("asChosenIn", same.map(({ token }) => t("tokenName", token)).join(", "))}
			</p>
		</>
	);
}

/** `text` as `#rrggbb`: with or without its #, three digits or six, in either case. */
export function hexOf(text: string): string | undefined {
	const digits = text.trim().replace(/^#/, "").toLowerCase();
	if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`;
	return /^[0-9a-f]{3}$/.test(digits) ? `#${[...digits].map((digit) => digit + digit).join("")}` : undefined;
}

function HexField({
	value,
	onChange,
}: {
	readonly value: string;
	readonly onChange: ((value: string) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	// What is typed, until it is a colour and the field is left: another's change shows in a field nobody types in.
	const [typed, setTyped] = useState<string>();
	const wrong = typed !== undefined && hexOf(typed) === undefined;
	const hint = useId();
	return (
		<>
			<Input
				aria-describedby={wrong ? hint : undefined}
				aria-invalid={wrong || undefined}
				aria-label={t("hex")}
				className={styles.hex}
				data-themes-hex=""
				disabled={onChange === undefined}
				onBlur={() => setTyped(undefined)}
				onValueChange={(text: string) => {
					setTyped(text);
					// Three digits may be on their way to six: they count once the field is left.
					const color = text.replace("#", "").length === 6 ? hexOf(text) : undefined;
					if (color !== undefined && color !== value) onChange?.(color);
				}}
				onKeyDown={(event) => {
					const color = event.key === "Enter" && typed !== undefined ? hexOf(typed) : undefined;
					if (color === undefined) return;
					onChange?.(color);
					setTyped(undefined);
				}}
				spellCheck={false}
				value={typed ?? value}
			/>
			{wrong ? (
				<small className={styles.wrong} id={hint}>
					{t("notHex")}
				</small>
			) : null}
		</>
	);
}
