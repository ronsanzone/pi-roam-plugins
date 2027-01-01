import { useState } from "react";
import { stateOf } from "../model/marks.ts";
import { useFinds } from "./Findings.tsx";
import { useDesk } from "./state.tsx";
import { type, typed } from "./words.ts";

/** The end of a round: what goes back, to whom, and as what. */
export function Finish({ close }: { close(): void }) {
	const { review, notes, drafts, states, newer, to, loop, finish, go: lead } = useDesk();
	const finds = useFinds();
	const undecided = finds.open.length + finds.waiting.length;
	const name = `word ${review.place}`;
	const [word, setWord] = useState(() => typed(name));
	// One name for this round from the first press on: a second press, or one after an error, sends the same.
	const [key] = useState(() => crypto.randomUUID());
	const [sending, setSending] = useState(false);
	const [failed, setFailed] = useState<string>();
	const [here, setHere] = useState(to.gone !== undefined);
	const waiting = notes.filter((n) => ["back", "sent", "asked"].includes(stateOf(n))).length;
	const [verdict, setVerdict] = useState<"changes" | "approved">(drafts.length || waiting ? "changes" : "approved");
	const all = review.facts.files;
	const unread = all.filter((f) => states.get(f.path) === "unread").length;
	const changed = all.filter((f) => states.get(f.path) === "changed").length;
	const empty = verdict === "changes" && !drafts.length && !word.trim();
	// A colleague's pull request, which no agent here made: to approve it is a word to oneself, and nothing is sent.
	const foreign = review.source.kind === "pr" && loop?.asked !== true;
	const count = (n: number, one: string, many: string) => (n === 1 ? `One ${one}` : `${n} ${many}`);
	const left = [
		unread > 0 && `${unread} of ${all.length} files not read.`,
		changed > 0 && `${changed} changed since you read ${changed === 1 ? "it" : "them"}.`,
		waiting > 0 && `${count(waiting, "note", "notes")} not settled.`,
		newer !== undefined && "There is newer code than this.",
	].filter(Boolean);
	const go = () => {
		if (sending || empty) return;
		setSending(true);
		setFailed(undefined);
		finish({ key, verdict, word, here: here && to.here !== undefined }).then(
			() => {
				type(name, "");
				close();
			},
			(error: Error) => {
				setSending(false);
				setFailed(error.message.replace(/^gneiss: /, ""));
			},
		);
	};
	const choice = (value: typeof verdict, title: string, about: string) => (
		<label className="choice">
			<input type="radio" name="verdict" checked={verdict === value} onChange={() => setVerdict(value)} />
			<span>
				<b>{title}</b>
				<span>{about}</span>
			</span>
		</label>
	);
	return (
		<div className="finish" role="dialog" aria-label="Finish review">
			<div className="head">
				<b>Finish round {(loop?.round ?? 0) + 1}</b>
				<button type="button" className="quiet" onClick={close}>
					Close
				</button>
			</div>
			<div className="sheet">
				<div role="radiogroup" aria-label="Verdict">
					{choice(
						"changes",
						foreign ? "Have them looked at" : "Changes requested",
						drafts.length
							? `${count(drafts.length, "note goes", "notes go")} back in one message.`
							: "Say below what should change.",
					)}
					{choice(
						"approved",
						foreign ? "Mark reviewed" : "Approved",
						foreign
							? "For yourself. Nothing is sent or posted."
							: `${drafts.length ? "Your notes go along as remarks. " : ""}Nothing is merged or pushed.`,
					)}
				</div>
				<textarea
					rows={2}
					aria-label="A word on top"
					placeholder="A word on top"
					value={word}
					onChange={(e) => {
						setWord(e.target.value);
						type(name, e.target.value);
					}}
					onKeyDown={(e) => e.stopPropagation()}
				/>
				{left.length > 0 && <p>{left.join(" ")}</p>}
				{undecided > 0 && (
					<p>
						{count(undecided, "finding", "findings")} not decided, which {undecided === 1 ? "stays" : "stay"}{" "}
						here.{" "}
						<button
							type="button"
							className="redraw"
							onClick={() => {
								close();
								lead({ finds: "list" });
							}}
						>
							Look at {undecided === 1 ? "it" : "them"}
						</button>
					</p>
				)}
				{to.here !== undefined && !(foreign && verdict === "approved") && (
					<div className="whom" role="radiogroup" aria-label="To">
						{to.gone ? (
							<p>It can’t go back: {to.gone}.</p>
						) : (
							<label>
								<input type="radio" name="whom" checked={!here} onChange={() => setHere(false)} />
								To {to.name}
							</label>
						)}
						<label>
							<input type="radio" name="whom" checked={here} onChange={() => setHere(true)} />
							To {to.here}
							{to.gone ? " instead" : ", here"}
						</label>
					</div>
				)}
				{failed && <p className="failed">Not sent: {failed}</p>}
			</div>
			<div className="send">
				{to.here === undefined && <span>{foreign && verdict === "approved" ? "" : `To ${to.name}`}</span>}
				<button type="button" className="main" disabled={sending || empty} onClick={go}>
					{sending ? "Sending" : foreign && verdict === "approved" ? "Mark reviewed" : "Send"}
				</button>
			</div>
		</div>
	);
}
