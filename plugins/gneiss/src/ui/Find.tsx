import { useMemo, useState } from "react";
import { useHost } from "./host.ts";
import { useDesk } from "./state.tsx";

/** To any part, symbol or file by name. */
export function Find({ close }: { close(): void }) {
	const { atlas, review, index, go, open } = useDesk();
	const host = useHost();
	const [text, setText] = useState("");
	const [at, setAt] = useState(0);
	const found = useMemo(() => {
		const q = text.toLowerCase();
		if (/github\.com\/.+\/pull\/\d+|\.\.|^[0-9a-f]{7,40}$/.test(q)) {
			return [
				{ key: "review", name: `Review ${text.trim()}`, from: "another change", go: () => host.goTo(text.trim()) },
			];
		}
		if (!q)
			return atlas.parts.slice(0, 12).map((p) => ({
				key: p.id,
				name: p.name,
				from: "part",
				go: () => go({ part: p.id, tab: "contracts", symbol: undefined, path: undefined }),
			}));
		const score = (name: string) => {
			const n = name.toLowerCase().indexOf(q);
			return n === -1 ? 0 : 1000 - n * 10 - name.length;
		};
		return [
			...atlas.parts.map((p) => ({
				key: p.id,
				name: p.name,
				from: "part",
				score: score(p.name) * 1.5,
				go: () => go({ part: p.id, tab: "contracts" as const, symbol: undefined, path: undefined }),
			})),
			...review.facts.symbols.map((s) => ({
				key: s.id,
				name: s.id.split("#")[1]!,
				from: s.path,
				score: score(s.name) + Math.min(60, index.callers.get(s.id)?.length ?? 0),
				go: () => open(s.id),
			})),
			...review.facts.files.map((f) => ({
				key: f.path,
				name: f.path.split("/").at(-1)!,
				from: f.path,
				score: score(f.path.split("/").at(-1)!) - 5,
				go: () => open(f.path),
			})),
		]
			.filter((r) => r.score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, 14);
	}, [text, atlas, review, index, go, open, host]);
	const pick = (i: number) => {
		found[i]?.go();
		close();
	};
	return (
		<div className="veil" onClick={close}>
			<div className="find" onClick={(e) => e.stopPropagation()}>
				<input
					autoFocus
					value={text}
					placeholder="Part, function or file. Or a commit, a..b, a pull request's address"
					onChange={(e) => {
						setText(e.target.value);
						setAt(0);
					}}
					onKeyDown={(e) => {
						e.stopPropagation();
						if (e.key === "Escape") close();
						if (e.key === "Enter") pick(at);
						if (e.key === "ArrowDown") {
							e.preventDefault();
							setAt(Math.min(found.length - 1, at + 1));
						}
						if (e.key === "ArrowUp") {
							e.preventDefault();
							setAt(Math.max(0, at - 1));
						}
					}}
				/>
				{found.map((r, i) => (
					<button
						type="button"
						key={r.key}
						data-on={i === at || undefined}
						onPointerMove={() => setAt(i)}
						onClick={() => pick(i)}
					>
						<b>{r.name}</b>
						<span>{r.from}</span>
					</button>
				))}
			</div>
		</div>
	);
}
