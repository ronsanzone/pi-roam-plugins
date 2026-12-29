// What an automation runs and what came of it, as Pi shows the same in a chat: code in colors with its line numbers, a
// command's output in the code font, an agent's answer as Markdown. What is cut says so.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, CodeSnippet, Collapsible, CopyButton } from "@earendil-works/elanor-react";
import { CodeText, ExpandMoreIcon, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import styles from "./automations.module.css";
import { useWords } from "./words.ts";

const LANGUAGES = { code: "javascript", shell: "bash", json: "json" } as const;
/** The lines shown before "Show all". */
const CODE = 24;
const CODE_NARROW = 8;
const OUTPUT = 12;

/** `text`'s lines, all of them once asked. */
function useCut(text: string, most: number, keep: "start" | "end") {
	const { t } = useWords();
	const [all, setAll] = useState(false);
	const lines = text.split("\n");
	// A few more aren't worth a button.
	const cut = lines.length > most * 1.25;
	const shown = all || !cut ? lines : keep === "start" ? lines.slice(0, most) : lines.slice(-most);
	const toggle = cut ? (
		<Button
			className={styles.toggle}
			density="compact"
			hierarchy="tertiary"
			onClick={() => setAll(!all)}
			data-automation-all=""
		>
			{all ? t("showLess") : t("showAll", String(lines.length))}
		</Button>
	) : null;
	return { shown, toggle, cut: cut && !all };
}

/** Each line a grid row beside its number, so that a long one wraps under itself. */
export function Code({ code, language }: { readonly code: string; readonly language: keyof typeof LANGUAGES }) {
	const { t } = useWords();
	const narrow = useNarrowViewport();
	const { shown, toggle, cut } = useCut(code, narrow ? CODE_NARROW : CODE, "start");
	return (
		<div className={styles.content}>
			<CodeSnippet
				actions={<CopyButton aria-label={t("copy")} value={code} />}
				className={styles.code}
				data-cut={cut ? "end" : undefined}
			>
				{shown.length === 1 ? (
					<span className={styles.hanging}>
						<CodeText code={shown[0]!} language={LANGUAGES[language]} />
					</span>
				) : (
					shown.map((line, n) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a line is where it is.
						<span className={styles.line} data-line={n + 1} key={n}>
							<CodeText code={line === "" ? "\u200b" : line} language={LANGUAGES[language]} />
						</span>
					))
				)}
			</CodeSnippet>
			{toggle}
		</div>
	);
}

/** What a command or code said: its end, where what came of it is. */
export function Output({ text }: { readonly text: string }) {
	const { shown, toggle, cut } = useCut(text, OUTPUT, "end");
	return (
		<div className={styles.content}>
			{toggle}
			<CodeSnippet className={styles.code} data-cut={cut ? "start" : undefined}>
				{shown.join("\n")}
			</CodeSnippet>
		</div>
	);
}

/** An agent's answer. */
export function Answer({ text }: { readonly text: string }) {
	return (
		<div className={styles.answer} data-automation-answer="">
			<Markdown text={text} />
		</div>
	);
}

/** What is looked at now and then, folded under its name. */
export function Fold({
	label,
	open = false,
	data,
	children,
}: {
	readonly label: string;
	readonly open?: boolean;
	/** The hook a test finds its button by. */
	readonly data: `data-${string}`;
	readonly children: ReactNode;
}) {
	return (
		<Collapsible.Root defaultOpen={open}>
			<Collapsible.Trigger className={styles.fold} {...{ [data]: "" }}>
				{label}
				<ExpandMoreIcon className={styles.chevron} />
			</Collapsible.Trigger>
			<Collapsible.Panel>
				<div className={styles.folded}>{children}</div>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}
