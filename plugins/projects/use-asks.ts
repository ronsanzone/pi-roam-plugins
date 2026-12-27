// The questions the plan's workers asked the reader themselves: read from the reader's own Inbox, so each person sees
// what they may answer. Read again whenever the Inbox changes and after a reconnect; the last read stays shown
// meanwhile, and a question answered here or anywhere else leaves with the next read.
import { RequestInbox, type RequestView } from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import type { Plan } from "./contract.ts";
import { type Ask, asksOf } from "./groups.ts";

const READ = ["revision"] as const;
/** One read's rows, and how many reads at most: with more waiting than that, the Inbox itself is the place. */
const PAGE = 100;
const PAGES = 3;
const NONE: readonly RequestView[] = [];

/** The open questions the workers of `plan` asked the reader; none while there is no plan, no worker, or no read yet. */
export function useAsks(plan: Plan | undefined): readonly Ask[] {
	// Held only where a worker could have asked: the status line stands under every session's message box.
	const asked = plan !== undefined && plan.workers.length > 0;
	const hold = useHeld(RequestInbox, asked ? {} : undefined, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const { overlap } = useAction(held);
	const [inbox, setInbox] = useState(NONE);
	useEffect(() => {
		if (held === undefined || !connected || revision === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			const rows: RequestView[] = [];
			let after: RequestView["request"] | undefined;
			for (let read = 0; read < PAGES; read++) {
				const page = await held.plain.actionablePage(
					{ limit: PAGE, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				rows.push(...page.rows);
				after = page.next;
				if (after === undefined) break;
			}
			return rows;
		}).then((read) => {
			if (current && read.kind === "done") setInbox(read.value);
		});
		return () => {
			current = false;
		};
	}, [held, connected, revision, overlap]);
	return useMemo(() => (plan === undefined || !asked ? [] : asksOf(plan, inbox)), [plan, asked, inbox]);
}
