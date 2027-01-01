import type { Change, Sym } from "../model/types.ts";
import { Telling } from "./tour/Telling.tsx";

export const num = (n: number) => n.toLocaleString("en-US");

export function Count({ add, del }: { add: number; del: number }) {
	return (
		<span className="count">
			{add > 0 && <span className="add">+{num(add)}</span>}
			{del > 0 && <span className="del">−{num(del)}</span>}
		</span>
	);
}

/** How much changed here, against the most anywhere: by its square root, so that small parts can still be seen. */
export function Weight({ add, del, most }: { add: number; del: number; most: number }) {
	const long = Math.sqrt((add + del) / most) * 100;
	const share = add + del ? (add / (add + del)) * long : 0;
	return (
		<span className="weight">
			<i className="add" style={{ width: `${share}%` }} />
			<i className="del" style={{ width: `${long - share}%` }} />
		</span>
	);
}

const SIGN: Record<Change, string> = { added: "+", removed: "−", modified: "~", same: "" };
const takes = (sig: string, name: string): string[] => {
	const from = sig.indexOf("(", sig.indexOf(name));
	if (from < 0) return [];
	const out = [""];
	for (let i = from + 1, deep = 0; i < sig.length; i++) {
		const c = sig[i]!;
		if (deep === 0 && c === ")") break;
		if ("([{<".includes(c)) deep++;
		else if (")]}>".includes(c)) deep--;
		if (c === "," && deep === 0) out.push("");
		else out[out.length - 1] += c;
	}
	return out.map((p) => p.trim().replace(/\s+/g, " ")).filter(Boolean);
};
/** A changed declaration on one line, with what it takes now that it did not, and the other way round. */
export function Declared({ symbol: { name, kind, change, sigOld, sigNew } }: { symbol: Sym }) {
	const runs = kind === "function" || kind === "method";
	const [was, is] = runs && sigOld && sigNew ? [takes(sigOld, name), takes(sigNew, name)] : [[], []];
	const gone = was.filter((p) => !is.includes(p));
	const come = is.filter((p) => !was.includes(p));
	return (
		<>
			<i>{SIGN[change]}</i>
			<b>{name}</b>
			{runs ? (
				<>
					({come.length > 0 && <ins>{come.join(", ")}</ins>}
					{gone.length > 0 && come.length > 0 && " "}
					{gone.length > 0 && <del>{gone.join(", ")}</del>})
				</>
			) : (
				<small> {kind === "class" ? "type" : kind}</small>
			)}
		</>
	);
}

const STATE = { unread: "Not read", some: "Partly read", read: "Read", changed: "Changed since you read it" };
/** How far a file or a part is read: a shape first, then a color. */
export const Ring = ({ state }: { state: keyof typeof STATE }) => (
	<i className="ring" data-state={state} role="img" aria-label={STATE[state]} title={STATE[state]} />
);
export function stateOf(files: string[], states: Map<string, string>): keyof typeof STATE {
	const all = files.map((f) => states.get(f));
	if (all.includes("changed")) return "changed";
	const read = all.filter((s) => s === "read").length;
	return read === 0 ? "unread" : read === all.length ? "read" : "some";
}

export const WORD: Record<Change, string> = { added: "new", removed: "gone", modified: "changed", same: "as before" };
export function Mark({ change }: { change: Change }) {
	return (
		<span className="mark" data-change={change}>
			{WORD[change]}
		</span>
	);
}

/** A model's Markdown. A name in backticks that is in the change opens it. */
export const Prose = ({ text }: { text: string }) => (
	<div className="prose">
		<Telling text={text} />
	</div>
);
