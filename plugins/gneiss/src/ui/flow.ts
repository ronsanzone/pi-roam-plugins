import type { FlowStep } from "../model/types.ts";

/** The step before this one on the path the code takes now: a step that is gone leads nowhere. */
export function comesFrom(steps: FlowStep[], i: number): number {
	for (let n = i - 1; n >= 0; n--)
		if (steps[n]!.change !== "removed" || (n === i - 1 && steps[i]!.change === "removed")) return n;
	return -1;
}
