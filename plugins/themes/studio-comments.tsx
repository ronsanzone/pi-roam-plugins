// A draft's comments: one box to add one, on the colour picked or the whole draft, and the open ones, newest first, each
// with its answers. Agents answer through their tools; resolving one takes it out of the way.

import { Button, SegmentedControl, TextArea } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Access, ChatBubbleIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AskAgent } from "./ask-agent.tsx";
import type { Commented } from "./beside.ts";
import { type About, type Comment, type DraftKind, WORDS_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./studio.module.css";
import { When } from "./when.tsx";

type Discuss = Access<typeof DraftKind.contract, "discuss"> | undefined;
type OnColor = NonNullable<About>;

const tooLong = (text: string) => text.trim().length > WORDS_MAX;

export function Comments(props: {
	readonly comments: readonly Comment[];
	/** The colour picked now; `null` on an empty side. */
	readonly about: About;
	readonly discuss: Discuss;
	readonly onShow: (about: OnColor) => void;
	/** The way to an agent. */
	readonly ask: ReactNode;
}) {
	const { comments, about, discuss, onShow, ask } = props;
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const section = useRef<HTMLElement>(null);
	const newest = comments.toReversed();
	const open = newest.filter(({ resolved }) => !resolved);
	const resolved = newest.filter((comment) => comment.resolved);
	return (
		<section aria-label={t("comments")} className={styles.comments} ref={section}>
			<h3>{t("comments")}</h3>
			{discuss === undefined ? null : <Compose about={about} discuss={discuss} />}
			{ask}
			{comments.length === 0 ? <p className={styles.note}>{t("noComments")}</p> : null}
			{[...open, ...(all ? resolved : [])].map((comment) => (
				<One
					comment={comment}
					discuss={discuss}
					key={comment.id}
					onGone={() => section.current?.querySelector("textarea")?.focus()}
					onShow={onShow}
				/>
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

/** A comment on a whole draft, written over its frame: a button, and the box it opens. */
export function Remark({ of, workspace }: { readonly of: Commented; readonly workspace: WorkspaceId }) {
	const { thing, name, comments, discuss } = of;
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const count = comments.filter(({ about, resolved }) => about === null && !resolved).length;
	if (discuss === undefined) return null;
	return (
		<>
			<Button
				aria-expanded={open}
				data-themes-remark=""
				hierarchy="tertiary"
				iconStart={<ChatBubbleIcon />}
				onClick={() => setOpen(!open)}
				ref={button}
			>
				{count === 0 ? t("addComment") : t("commented", String(count))}
			</Button>
			{open ? (
				// biome-ignore lint/a11y/noStaticElementInteractions: Escape pressed in the box inside.
				<div
					className={styles.remark}
					data-themes-remark-box=""
					onKeyDown={(event) => {
						if (event.key !== "Escape") return;
						event.stopPropagation();
						setOpen(false);
						button.current?.focus();
					}}
				>
					<Compose about={null} discuss={discuss} now />
					<AskAgent comments={comments} draft={{ workspace, thing }} name={name} />
				</div>
			) : null}
		</>
	);
}

function Compose(props: {
	/** `null`: the whole draft, with no other choice. */
	readonly about: About;
	readonly discuss: NonNullable<Discuss>;
	/** Opened to write in at once. */
	readonly now?: boolean;
}) {
	const { about, discuss, now = false } = props;
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	const [whole, setWhole] = useState(false);
	// Another colour picked is what the next comment is about.
	const picked = about === null ? "" : `${about.side} ${about.color}`;
	const [last, setLast] = useState(picked);
	if (picked !== last) {
		setLast(picked);
		setWhole(false);
	}
	// One line until it is written in, so the comments themselves stay in view.
	const [open, setOpen] = useState(now);
	const box = useRef<HTMLTextAreaElement>(null);
	const action = useAction(discuss);
	const send = async () => {
		if (text.trim() === "" || tooLong(text)) return;
		const sent = await action.run((ctx) => discuss.comment({ about: whole ? null : about, text: text.trim() }, ctx));
		if (sent.kind === "done") {
			setText("");
			setOpen(now);
			if (now) box.current?.focus();
		}
	};
	return (
		<div className={styles.compose}>
			<TextArea
				aria-label={t("say")}
				autoFocus={now}
				ref={box}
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
					{about === null ? null : (
						<SegmentedControl.Root
							aria-label={t("about")}
							density="compact"
							onValueChange={([next]) => {
								if (next !== undefined) setWhole(next === "whole");
							}}
							value={[whole ? "whole" : "color"]}
						>
							<SegmentedControl.Item value="color">{t("colorName", about.color)}</SegmentedControl.Item>
							<SegmentedControl.Item value="whole">{t("wholeDraft")}</SegmentedControl.Item>
						</SegmentedControl.Root>
					)}
					<Button
						data-themes-comment=""
						disabled={text.trim() === "" || tooLong(text)}
						hierarchy="secondary"
						onClick={() => void send()}
						pending={action.pending}
					>
						{t("addComment")}
					</Button>
				</div>
			) : null}
			<ErrorLine text={tooLong(text) ? t("tooLong", String(WORDS_MAX), String(text.trim().length)) : action.error} />
		</div>
	);
}

function One(props: {
	readonly comment: Comment;
	readonly discuss: Discuss;
	readonly onShow: (about: OnColor) => void;
	/** It leaves the list, and the focus with it. */
	readonly onGone: () => void;
}) {
	const { comment, discuss, onShow, onGone } = props;
	const { id, about, resolved } = comment;
	const { t } = useMessages(messages);
	const [answer, setAnswer] = useState<string>();
	const again = useRef<HTMLButtonElement>(null);
	const written = useRef(false);
	// The answer closed: the focus back on the button that opened it.
	useEffect(() => {
		if (answer !== undefined) written.current = true;
		else if (written.current) {
			written.current = false;
			again.current?.focus();
		}
	}, [answer]);
	const action = useAction(discuss);
	const resolve = async () => {
		if (discuss === undefined) return;
		const done = await action.run((ctx) => discuss.resolve({ comment: id, resolved: !resolved }, ctx));
		if (done.kind === "done" && !resolved) onGone();
	};
	const send = async () => {
		if (discuss === undefined || answer === undefined || answer.trim() === "" || tooLong(answer)) return;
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
					<Button density="compact" hierarchy="tertiary" onClick={() => setAnswer("")} ref={again}>
						{t("answer")}
					</Button>
					<Button data-themes-resolve="" density="compact" hierarchy="tertiary" onClick={() => void resolve()}>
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
							disabled={answer.trim() === "" || tooLong(answer)}
							hierarchy="secondary"
							onClick={() => void send()}
							pending={action.pending}
						>
							{t("send")}
						</Button>
					</div>
				</div>
			)}
			<ErrorLine
				text={
					answer !== undefined && tooLong(answer)
						? t("tooLong", String(WORDS_MAX), String(answer.trim().length))
						: action.error
				}
			/>
		</article>
	);
}

function Said({ by, at, text }: Pick<Comment, "by" | "at" | "text">) {
	const { t } = useMessages(messages);
	return (
		<>
			<p className={styles.by}>
				<strong>{by.agent ? t("agent") : by.name}</strong>
				<When at={at} />
			</p>
			<p className={styles.said}>{text}</p>
		</>
	);
}
