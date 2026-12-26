import { type PointerEvent, useLayoutEffect, useRef } from "react";

/** Index once per report. Hover changes only the previous and next route's marks, not the chart tree. */
export function useRouteHighlight(report: object) {
	const root = useRef<HTMLElement>(null);
	const routes = useRef(new Map<string, Element[]>());
	const pointer = useRef<string | null>(null);
	const focus = useRef<string | null>(null);
	const active = useRef<string | null>(null);

	function highlight() {
		const route = pointer.current ?? focus.current;
		const next = route !== null && routes.current.has(route) ? route : null;
		if (next === active.current) return;
		for (const node of routes.current.get(active.current ?? "") ?? []) node.removeAttribute("data-usage-highlighted");
		for (const node of routes.current.get(next ?? "") ?? []) node.setAttribute("data-usage-highlighted", "");
		if ((next === null) !== (active.current === null))
			root.current?.toggleAttribute("data-usage-highlight-active", next !== null);
		active.current = next;
	}

	// biome-ignore lint/correctness/useExhaustiveDependencies: only a new report replaces the chart marks.
	useLayoutEffect(() => {
		const marks = root.current?.querySelectorAll("[data-usage-segment], [data-usage-swatch], [data-usage-route]");
		const next = new Map<string, Element[]>();
		for (const node of marks ?? []) {
			const route =
				node.getAttribute("data-usage-segment") ??
				node.getAttribute("data-usage-swatch") ??
				node.getAttribute("data-usage-route");
			if (route === null) continue;
			const list = next.get(route);
			if (list) list.push(node);
			else next.set(route, [node]);
		}
		routes.current = next;
		for (const node of next.get(active.current ?? "") ?? []) node.removeAttribute("data-usage-highlighted");
		root.current?.removeAttribute("data-usage-highlight-active");
		active.current = null;
		highlight();
	}, [report]);

	const clearPointer = () => {
		pointer.current = null;
		highlight();
	};
	const highlightBar = (event: PointerEvent<SVGSVGElement>) => {
		if (event.pointerType === "touch") return;
		const segment = event.target instanceof Element ? event.target.closest("[data-usage-segment]") : null;
		pointer.current = segment?.getAttribute("data-usage-segment") ?? null;
		highlight();
	};
	const routeHandlers = (route: string) => ({
		onBlur: () => {
			focus.current = null;
			highlight();
		},
		onFocus: () => {
			focus.current = route;
			highlight();
		},
		onPointerEnter: (event: PointerEvent) => {
			if (event.pointerType === "touch") return;
			pointer.current = route;
			highlight();
		},
		onPointerLeave: clearPointer,
	});
	return { root, clearPointer, highlightBar, routeHandlers };
}
