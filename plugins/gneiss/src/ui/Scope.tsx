import { useEffect, useRef, useState } from "react";
import { useHost } from "./host.ts";
import { useDesk } from "./state.tsx";

/** What of the change is looked at: all of it, only what is not committed, or one commit. */
export function ScopeButton() {
	const { review } = useDesk();
	const { goTo } = useHost();
	const [open, setOpen] = useState(false);
	// Under the button and within the map, over what would clip it.
	const [at, setAt] = useState({ left: 0, top: 0, width: 0, maxHeight: 0 });
	const root = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		if (!open) return;
		const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
		document.addEventListener("pointerdown", away);
		root.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
		return () => document.removeEventListener("pointerdown", away);
	}, [open]);
	const { scope, scopes } = review.source;
	// One thing to look at is no choice.
	if (!scopes || (scope.kind === "all" && scopes.commits.length + (scopes.uncommitted ? 1 : 0) < 2)) return null;
	const { commits, uncommitted } = scopes;
	const count =
		commits.length === 200
			? "200 or more commits"
			: `${commits.length} ${commits.length === 1 ? "commit" : "commits"}`;
	const inAll = [commits.length ? count : "", uncommitted ? "uncommitted work" : ""].filter(Boolean).join(" and ");
	const rows = [
		{ spec: scopes.all, name: "Everything", about: inAll, on: scope.kind === "all" },
		...(uncommitted || scope.kind === "uncommitted"
			? [{ spec: "uncommitted", name: "Only uncommitted work", about: "", on: scope.kind === "uncommitted" }]
			: []),
		...commits.map(({ spec, commit, title, at }) => ({
			spec,
			name: title,
			about: `${commit.slice(0, 7)}, ${ago(at)}`,
			on: scope.kind === "commit" && scope.commit === commit,
		})),
	];
	return (
		<span
			className="scope"
			ref={root}
			onKeyDown={(e) => {
				if (!open) return;
				e.stopPropagation();
				if (e.key === "Escape") {
					setOpen(false);
					root.current!.querySelector("button")!.focus();
				}
				const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
				if (!by) return;
				e.preventDefault();
				const all = [...root.current!.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
				all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus();
			}}
		>
			<button
				type="button"
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={(e) => {
					const button = e.currentTarget.getBoundingClientRect();
					const map = e.currentTarget.closest(".gneiss")!.getBoundingClientRect();
					const width = Math.min(340, map.width - 24);
					const top = button.bottom + 4;
					setAt({
						left: Math.max(map.left + 12, Math.min(button.left, map.right - 12 - width)),
						top,
						width,
						maxHeight: Math.min(420, map.bottom - top - 12),
					});
					setOpen(!open);
				}}
			>
				{scope.kind === "all"
					? "Everything"
					: scope.kind === "uncommitted"
						? "Only uncommitted work"
						: "One commit"}
			</button>
			{open && (
				<span role="menu" style={at}>
					{rows.map((r) => (
						<button
							type="button"
							role="menuitemradio"
							aria-checked={r.on}
							key={r.spec}
							onClick={() => {
								setOpen(false);
								if (!r.on) goTo(r.spec);
							}}
						>
							<b>{r.name}</b>
							{r.about && <span>{r.about}</span>}
						</button>
					))}
				</span>
			)}
		</span>
	);
}

function ago(at: number): string {
	const minutes = Math.round((Date.now() - at) / 60_000);
	if (minutes < 1) return "now";
	const [n, unit] =
		minutes < 60
			? [minutes, "minute"]
			: minutes < 1440
				? [Math.round(minutes / 60), "hour"]
				: [Math.round(minutes / 1440), "day"];
	return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}
