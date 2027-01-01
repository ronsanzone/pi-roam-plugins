import { type ReactNode, useEffect, useRef, useState } from "react";
import { useHost } from "./host.ts";
import { useDesk } from "./state.tsx";

export interface Choice {
	key: string;
	name: string;
	about?: string;
	/** Of several of which one is on. */
	on?: boolean;
	/** Only where the page shows it nowhere else: `narrow` beside a chat or on a phone, `low` on one held sideways. */
	only?: "narrow" | "low";
	does(): void;
}
/** A button with a few things to choose from, over the map. */
export function Menu({ label, name, rows, look }: { label: ReactNode; name?: string; rows: Choice[]; look?: string }) {
	const [open, setOpen] = useState(false);
	// Under the button and within the map, over what would clip it.
	const [at, setAt] = useState({ left: 0, top: 0, width: 0, maxHeight: 0 });
	const root = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		if (!open) return;
		const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
		document.addEventListener("pointerdown", away);
		const first = root.current?.querySelector<HTMLElement>("[aria-checked=true]");
		(first ?? root.current?.querySelector<HTMLElement>("[role^=menuitem]"))?.focus();
		return () => document.removeEventListener("pointerdown", away);
	}, [open]);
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
				const all = [...root.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")].filter(
					(one) => one.offsetParent !== null,
				);
				all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus();
			}}
		>
			<button
				type="button"
				className={look}
				aria-haspopup="menu"
				aria-expanded={open}
				{...(name ? { "aria-label": name } : {})}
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
				{label}
			</button>
			{open && (
				<span role="menu" style={at}>
					{rows.map((r) => (
						<button
							type="button"
							{...(r.on === undefined ? { role: "menuitem" } : { role: "menuitemradio", "aria-checked": r.on })}
							data-only={r.only}
							key={r.key}
							onClick={() => {
								setOpen(false);
								if (!r.on) r.does();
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

/** What of the change is looked at: all of it, only what is not committed, or one commit. */
export function ScopeButton() {
	const { review } = useDesk();
	const { goTo } = useHost();
	const { scope, scopes } = review.source;
	// One thing to look at is no choice.
	if (!scopes || (scope.kind === "all" && scopes.commits.length + (scopes.uncommitted ? 1 : 0) < 2)) return null;
	const { commits, uncommitted } = scopes;
	const count =
		commits.length === 200
			? "200 or more commits"
			: `${commits.length} ${commits.length === 1 ? "commit" : "commits"}`;
	const inAll = [commits.length ? count : "", uncommitted ? "uncommitted work" : ""].filter(Boolean).join(" and ");
	const row = (spec: string, name: string, about: string, on: boolean): Choice => ({
		...{ key: spec, name, about, on },
		does: () => goTo(spec),
	});
	const rows = [
		row(scopes.all, "Everything", inAll, scope.kind === "all"),
		...(uncommitted || scope.kind === "uncommitted"
			? [row("uncommitted", "Only uncommitted work", "", scope.kind === "uncommitted")]
			: []),
		...commits.map(({ spec, commit, title, at }) =>
			row(spec, title, `${commit.slice(0, 7)}, ${ago(at)}`, scope.kind === "commit" && scope.commit === commit),
		),
	];
	const label =
		scope.kind === "all" ? "Everything" : scope.kind === "uncommitted" ? "Only uncommitted work" : "One commit";
	return <Menu label={label} rows={rows} />;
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
