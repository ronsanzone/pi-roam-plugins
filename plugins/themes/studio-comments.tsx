// A draft's comments: one box to add one, on the colour picked or the whole draft, and the open ones, newest first, each
// with its answers. Agents answer through their tools; resolving one takes it out of the way.

import { Button, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { About, Comment, DraftKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./studio.module.css";

type Discuss = Access<typeof DraftKind.contract, "discuss"> | undefined;
type OnColor = NonNullable<About>;

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export function Comments(props: {
	readonly comments: readonly Comment[];
	/** The colour picked now; `null` on an empty side. */
	readonly about: About;
	readonly discuss: Discuss;
	readonly onShow: (about: OnColor) => void;
}) {
	const { comments, about, discuss, onShow } = props;
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const newest = comments.toReversed();
	const open = newest.filter(({ resolved }) => !resolved);
	const resolved = newest.filter((comment) => comment.resolved);
	return (
		<section aria-label={t("comments")} className={styles.comments}>
			<h3>{t("comments")}</h3>
			{discuss === undefined ? null : <Compose about={about} discuss={discuss} />}
			{comments.length === 0 ? <p className={styles.note}>{t("noComments")}</p> : null}
			{[...open, ...(all ? resolved : [])].map((comment) => (
				<One comment={comment} discuss={discuss} key={comment.id} onShow={onShow} />
			))}
			{resolved.length === 0 ? null : (
				<div>
					<Button hierarchy="tertiary" onClick={() => setAll(!all)}>
						{all ? t("hideResolved") : t("showResolved", String(resolved.length))}
					</Button>
				</div>
			)}
		</section>
	);
}

function Compose({ about, discuss }: { readonly about: About; readonly discuss: NonNullable<Discuss> }) {
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	const [whole, setWhole] = useState(false);
	// One line until it is written in, so the comments themselves stay in view.
	const [open, setOpen] = useState(false);
	const action = useAction(discuss);
	const send = async () => {
		if (text.trim() === "") return;
		const sent = await action.run((ctx) => discuss.comment({ about: whole ? null : about, text: text.trim() }, ctx));
		if (sent.kind === "done") {
			setText("");
			setOpen(false);
		}
	};
	return (
		<div className={styles.compose}>
			<TextArea
				aria-label={t("say")}
				data-themes-say=""
				onFocus={() => setOpen(true)}
				onKeyDown={(event) => {
					if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
						event.preventDefault();
						void send();
					}
				}}
				onValueChange={(value: string) => setText(value)}
				placeholder={t("say")}
				rows={open ? 2 : 1}
				value={text}
			/>
			{open ? (
				<div className={styles.composeEnd}>
					<SegmentedControl.Root
						aria-label={t("about")}
						density="compact"
						onValueChange={([next]) => {
							if (next !== undefined) setWhole(next === "whole");
						}}
						value={[whole || about === null ? "whole" : "color"]}
					>
						<SegmentedControl.Item disabled={about === null} value="color">
							{about === null ? t("colors") : t("colorName", about.color)}
						</SegmentedControl.Item>
						<SegmentedControl.Item value="whole">{t("wholeDraft")}</SegmentedControl.Item>
					</SegmentedControl.Root>
					<Button
						data-themes-comment=""
						disabled={text.trim() === ""}
						hierarchy="secondary"
						onClick={() => void send()}
						pending={action.pending}
					>
						{t("addComment")}
					</Button>
				</div>
			) : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

function One(props: {
	readonly comment: Comment;
	readonly discuss: Discuss;
	readonly onShow: (about: OnColor) => void;
}) {
	const { comment, discuss, onShow } = props;
	const { id, about, resolved } = comment;
	const { t } = useMessages(messages);
	const [answer, setAnswer] = useState<string>();
	const action = useAction(discuss);
	const send = async () => {
		if (discuss === undefined || answer === undefined || answer.trim() === "") return;
		const sent = await action.run((ctx) => discuss.answer({ comment: id, text: answer.trim() }, ctx));
		if (sent.kind === "done") setAnswer(undefined);
	};
	return (
		<article className={styles.comment} data-resolved={resolved || undefined} data-themes-comment-id={id}>
			<header>
				{about === null ? (
					<span>{t("wholeDraft")}</span>
				) : (
					<Button density="compact" hierarchy="tertiary" onClick={() => onShow(about)}>
						{`${t(about.side)}, ${t("colorName", about.color)}`}
					</Button>
				)}
			</header>
			<Said by={comment.by} at={comment.at} text={comment.text} />
			{comment.answers.map((each) => (
				<div className={styles.answer} key={each.at}>
					<Said {...each} />
				</div>
			))}
			{discuss === undefined ? null : answer === undefined ? (
				<div className={styles.composeEnd}>
					<Button density="compact" hierarchy="tertiary" onClick={() => setAnswer("")}>
						{t("answer")}
					</Button>
					<Button
						data-themes-resolve=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => void action.run((ctx) => discuss.resolve({ comment: id, resolved: !resolved }, ctx))}
					>
						{t(resolved ? "reopen" : "resolve")}
					</Button>
				</div>
			) : (
				<div className={styles.compose}>
					<TextArea
						aria-label={t("answer")}
						autoFocus
						onKeyDown={(event) => {
							if (event.key === "Escape") {
								event.stopPropagation();
								setAnswer(undefined);
							} else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
								event.preventDefault();
								void send();
							}
						}}
						onValueChange={(value: string) => setAnswer(value)}
						rows={2}
						value={answer}
					/>
					<div className={styles.composeEnd}>
						<Button density="compact" hierarchy="tertiary" onClick={() => setAnswer(undefined)}>
							{t("cancel")}
						</Button>
						<Button
							density="compact"
							disabled={answer.trim() === ""}
							hierarchy="secondary"
							onClick={() => void send()}
							pending={action.pending}
						>
							{t("send")}
						</Button>
					</div>
				</div>
			)}
			<ErrorLine text={action.error} />
		</article>
	);
}

function Said({ by, at, text }: Pick<Comment, "by" | "at" | "text">) {
	const { t } = useMessages(messages);
	return (
		<>
			<p className={styles.by}>
				<strong>{by.agent ? t("agent") : by.name}</strong>
				<time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString(undefined, WHEN)}</time>
			</p>
			<p className={styles.said}>{text}</p>
		</>
	);
}
