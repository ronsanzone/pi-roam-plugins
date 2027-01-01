import { useEffect, useRef, useState } from "react";
import { isRead, type Stop } from "../model/way.ts";
import { num } from "./bits.tsx";
import { files, lines, Words } from "./Findings.tsx";
import { useDesk } from "./state.tsx";

/** What to read, in the order the foot and the tour go by, with a reason each; and what no reason was found for. */
export function First() {
	const { way, next, index, states, tour, go, goTo } = useDesk();
	const first = way.filter((s) => s.kind !== "rest");
	const rest = way.filter((s) => s.kind === "rest");
	const [open, setOpen] = useState(first.length === 0);
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		root.current?.querySelector("li[data-next]")?.scrollIntoView({ block: "nearest" });
	}, []);
	const planned = first.filter((s) => s.kind === "first");
	const done = planned.filter((s) => isRead(s, states)).length;
	const size = (stops: Stop[]) =>
		stops.reduce((n, s) => n + s.files.reduce((m, f) => m + index.file.get(f)!.add + index.file.get(f)!.del, 0), 0);
	const count = rest.reduce((n, s) => n + s.files.length, 0);
	const unread = rest.reduce((n, s) => n + s.files.filter((f) => states.get(f) !== "read").length, 0);
	const tests = rest.reduce((n, s) => n + s.files.filter((f) => index.file.get(f)!.test).length, 0);
	const made = [...index.file.values()].filter((f) => f.noise).length;
	const said = planned.some((s) => /^(You kept|Effect): /.test(s.why[0] ?? ""));
	return (
		<section className="finds first" aria-label="Read this first">
			<header>
				<b>Read this first</b>
				{planned.length > 0 && (
					<span>
						{done} of {planned.length} read
					</span>
				)}
				<button type="button" className="quiet" onClick={() => go({ first: false })}>
					Close
				</button>
			</header>
			<div className="finds-body" ref={root}>
				<div>
					<p className="soft">
						{said ? "First what you kept and what the change reaches, then " : ""}
						{tour
							? `${said ? "the" : "The"} files of the tour, as it goes.`
							: planned.length
								? `${said ? "files" : "Files"} whose changed lines do something that wants care. Read from the code alone: no word on where the faults are.`
								: "No changed line stands out by what it does, so begin with the largest part."}
					</p>
					<ul className="finds-rows first-rows">
						{first.map((s) => (
							<Row key={s.id} stop={s} next={s === next} />
						))}
					</ul>
					<ul className="finds-rows first-rows apart">
						<li>
							<button type="button" aria-expanded={open} disabled={!rest.length} onClick={() => setOpen(!open)}>
								<b>Not covered</b>
								<span>
									{rest.length
										? `${files(count)}, ${lines(size(rest))}${tests ? `, ${num(tests)} of them tests` : ""}. ${unread ? `${num(unread)} not read` : "All read"}`
										: "Nothing: every file is above"}
									{made > 0 && `. Left out: ${files(made)} a tool wrote`}
								</span>
							</button>
						</li>
						{open && rest.map((s) => <Row key={s.id} stop={s} next={s === next} />)}
					</ul>
				</div>
			</div>
			<footer>
				{next ? (
					<button type="button" className="main go" onClick={() => goTo(next)}>
						Read {next.name}
					</button>
				) : (
					<p>All of it is read.</p>
				)}
			</footer>
		</section>
	);
}

function Row({ stop, next }: { stop: Stop; next: boolean }) {
	const { index, states, markRead, goTo } = useDesk();
	const read = isRead(stop, states);
	const size = stop.files.reduce((n, f) => n + index.file.get(f)!.add + index.file.get(f)!.del, 0);
	return (
		<li data-next={next || undefined} data-state={read ? "off" : undefined}>
			{stop.kind === "news" ? (
				<i />
			) : (
				<label>
					<input
						type="checkbox"
						aria-label={`${stop.name} is read`}
						checked={read}
						onChange={(e) => markRead(stop.files, e.target.checked)}
					/>
				</label>
			)}
			<button type="button" className="go" onClick={() => goTo(stop)}>
				<b>{stop.name}</b>
				<span>
					{stop.why.length > 0 ? (
						<Words text={stop.why.join(". ")} />
					) : (
						`${files(stop.files.length)}, ${lines(size)}`
					)}
				</span>
			</button>
		</li>
	);
}
