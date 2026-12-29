import { useMemo } from "react";
import { Mark } from "./bits.tsx";
import { comesFrom } from "./flow.ts";
import type { Hover } from "./map/Map.tsx";
import { useDesk } from "./state.tsx";

/** The line under the map: the step of the flow being walked, or what the pointer is on. */
export function Caption({ hover }: { hover: Hover }) {
	const { atlas, index, view, go, open, walk, annotate } = useDesk();
	const flow = atlas.flows.find((f) => f.id === view.flow);
	if (flow) {
		const step = flow.steps[view.step]!;
		return (
			<div className="caption walk">
				<div className="where">
					<b>{flow.name}</b>
					<span>
						{view.step + 1} of {flow.steps.length}
					</span>
					<Mark change={step.change} />
				</div>
				<p>{step.text}</p>
				<div className="acts">
					<button type="button" onClick={() => walk(view.step - 1)} disabled={view.step === 0}>
						Back
					</button>
					<button
						type="button"
						className="main"
						onClick={() => walk(view.step + 1)}
						disabled={view.step === flow.steps.length - 1}
					>
						Next
					</button>
					<button
						type="button"
						onClick={() => (step.symbol ? open(step.symbol) : go({ part: step.part, tab: "contracts" }))}
					>
						{step.symbol ? <code>{step.symbol.split("#")[1]}</code> : index.part.get(step.part)!.name}
					</button>
					<button
						type="button"
						className="quiet"
						onClick={() => annotate({ kind: "step", part: step.part, flow: flow.id, step: view.step })}
					>
						Ask
					</button>
					<button
						type="button"
						className="quiet"
						onClick={() => go({ sequence: !view.sequence, part: undefined })}
					>
						{view.sequence ? "On the map" : "As a sequence"}
					</button>
					<button type="button" className="quiet" onClick={() => go({ flow: undefined, sequence: false })}>
						End
					</button>
				</div>
			</div>
		);
	}
	const link = hover.link === undefined ? undefined : atlas.links[hover.link];
	if (link) {
		return (
			<div className="caption">
				<b>
					{index.part.get(link.from)!.name} → {index.part.get(link.to)!.name}
				</b>{" "}
				{link.label}.{" "}
				<span>
					{link.names.length ? (
						<>
							{link.change === "removed" ? "No longer uses" : "New"}:{" "}
							<code>{link.names.slice(0, 4).join(", ")}</code>
							{link.names.length > 4 && ` and ${link.names.length - 4} more`}.
						</>
					) : link.evidence ? (
						`${link.evidence} calls and uses in the changed code, as before.`
					) : (
						"No direct call found in the changed code."
					)}{" "}
					Click to ask.
				</span>
			</div>
		);
	}
	const part = hover.part && hover.part !== view.part ? index.part.get(hover.part) : undefined;
	if (!part) return null;
	return (
		<div className="caption">
			<b>{part.name}</b> {part.summary || part.role}{" "}
			<span>
				{part.files.length} {part.files.length === 1 ? "file" : "files"}
			</span>
		</div>
	);
}

/** The flow as a sequence: a line per part, time downwards. */
export function Sequence() {
	const { atlas, index, view, go, open } = useDesk();
	const flow = atlas.flows.find((f) => f.id === view.flow)!;
	const parts = useMemo(() => [...new Set(flow.steps.map((s) => s.part))], [flow]);
	const col = (part: string) => parts.indexOf(part);
	return (
		<div className="sequence" style={{ "--cols": parts.length } as object}>
			<div className="heads">
				{parts.map((id) => (
					<button
						type="button"
						key={id}
						data-change={index.part.get(id)!.change}
						onClick={() => go({ part: id, sequence: false, tab: "contracts" })}
					>
						{index.part.get(id)!.name}
					</button>
				))}
			</div>
			<div className="rows">
				<div className="lives">
					{parts.map((id) => (
						<i key={id} />
					))}
				</div>
				{flow.steps.map((step, i) => {
					const to = col(step.part);
					const last = comesFrom(flow.steps, i);
					const from = last < 0 ? to : col(flow.steps[last]!.part);
					const [l, r] = [Math.min(from, to), Math.max(from, to)];
					return (
						<button
							type="button"
							// biome-ignore lint: steps have no other name
							key={i}
							className="row"
							data-change={step.change}
							data-on={i === view.step || undefined}
							onClick={() => (i === view.step && step.symbol ? open(step.symbol) : go({ step: i }))}
						>
							{from !== to && (
								<span
									className="arrow"
									data-back={to < from || undefined}
									style={{ gridColumn: `${l * 2 + 2} / ${r * 2 + 2}` }}
								/>
							)}
							<span className="node" style={{ gridColumn: `${to * 2 + 1} / ${to * 2 + 3}` }}>
								{i + 1}
							</span>
							<span
								className="words"
								data-left={to >= parts.length / 2 || undefined}
								style={{ gridColumn: to >= parts.length / 2 ? `1 / ${to * 2 + 2}` : `${to * 2 + 2} / -1` }}
							>
								{step.symbol && <code>{step.symbol.split("#")[1]}</code>} {step.text}
							</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}
