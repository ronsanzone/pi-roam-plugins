// What a chat seldom shows, in one small page: buttons, statuses, the rows and fills a colour is corrected for, a diff,
// code and people. Named by the names the studio has for them (`names.ts`).

import { Button, Input } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import { messages } from "./messages.ts";
import styles from "./studio.module.css";
import { PREFIX, type SurfaceName } from "./tokens.ts";

const color = (token: string) => `var(${PREFIX}${token})`;
const STATUSES = ["negative", "positive", "warning", "information"] as const;
const ROWS: readonly [SurfaceName, string][] = [
	["page", "transparent"],
	["pageHover", color("background-fill-ghost-neutral-hover")],
	["pagePressed", color("background-fill-ghost-neutral-active")],
	["menu", color("background-surface")],
	["field", color("background-fill-secondary")],
];
const TEXTS = ["text-primary", "text-secondary", "text-link"];
const CODE = ["comment", "keyword", "function", "string", "number", "type", "punctuation"];

export function Samples() {
	const { t } = useMessages(messages);
	const text = (token: string) => (
		<span key={token} style={{ color: color(token) }}>
			{t("tokenName", token)}
		</span>
	);
	return (
		<div className={styles.samples}>
			<div className={styles.sampleRow}>
				<Button>{t("tokenName", "background-fill-primary")}</Button>
				<Button hierarchy="secondary">{t("cancel")}</Button>
				<Button semantic="negative">{t("tokenName", "background-fill-primary-negative")}</Button>
				<Button semantic="positive">{t("tokenName", "background-fill-primary-positive")}</Button>
			</div>
			<Input aria-label={t("hex")} defaultValue="#c87d2a" />
			<div className={styles.sampleGrid}>
				{ROWS.map(([name, background]) => (
					<p key={name} style={{ background }}>
						{TEXTS.map(text)}
						<small>{t("surfaceName", name)}</small>
					</p>
				))}
			</div>
			<div className={styles.sampleRow}>
				{STATUSES.map((status) => (
					<p
						className={styles.sampleStatus}
						key={status}
						style={
							{
								background: color(`background-fill-secondary-${status}`),
								borderColor: color(`border-${status}`),
								color: color(`text-on-secondary-fill-${status}`),
							} as CSSProperties
						}
					>
						{t("tokenName", `text-${status}`)}
					</p>
				))}
			</div>
			<pre className={styles.sampleCode} style={{ background: color("background-fill-secondary") }}>
				{CODE.map((name) => text(`text-code-${name}`))}
			</pre>
			<pre className={styles.sampleCode}>
				{(["negative", "positive"] as const).map((status) => (
					<span key={status} style={{ background: color(`background-fill-secondary-${status}`) }}>
						{CODE.slice(0, 4).map((name) => (
							<span
								key={name}
								style={{
									color: color(`text-code-${name}`),
									background:
										name === "function" ? color(`background-fill-secondary-${status}-active`) : undefined,
								}}
							>
								{t("tokenName", `text-code-${name}`)}{" "}
							</span>
						))}
					</span>
				))}
			</pre>
			<div className={styles.sampleRow}>{[1, 2, 3, 4, 5, 6].map((at) => text(`text-message-sender-${at}`))}</div>
			<div className={styles.sampleBars}>
				{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((at) => (
					<span key={at} style={{ background: color(`background-fill-data-viz-${at}00`) }} />
				))}
			</div>
		</div>
	);
}
