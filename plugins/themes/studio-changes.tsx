// A draft's last changes, a person's and the agents', newest first: each can be gone back to before.

import { Button } from "@earendil-works/elanor-react";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Change, DraftKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./studio.module.css";
import { When } from "./when.tsx";

type Edit = Access<typeof DraftKind.contract, "edit">;

export function Changes({ changes, edit }: { readonly changes: readonly Change[]; readonly edit: Edit }) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const action = useAction(edit);
	if (changes.length === 0) return null;
	return (
		<section aria-label={t("changes")} className={styles.changes}>
			<h3>{t("changes")}</h3>
			<ul>
				{(all ? changes : changes.slice(0, 1)).map(({ id, kind, side, color, by, at }, newer) => (
					<li data-themes-change={kind} key={id}>
						<span>
							{t(
								"didChange",
								by.agent ? t("agent") : by.name,
								kind,
								t(side),
								color === null ? "" : t("colorName", color),
							)}{" "}
							<When at={at} />
						</span>
						<Button
							density="compact"
							hierarchy="tertiary"
							onClick={() => void action.run((ctx) => edit.goBack({ change: id }, ctx))}
						>
							{newer === 0 ? t("undo") : t("undoWith", String(newer))}
						</Button>
					</li>
				))}
			</ul>
			<ErrorLine text={action.error} />
			{changes.length === 1 ? null : (
				<div>
					<Button density="compact" hierarchy="tertiary" onClick={() => setAll(!all)}>
						{all ? t("hideChanges") : t("showChanges", String(changes.length - 1))}
					</Button>
				</div>
			)}
			{all ? <p className={styles.note}>{t("undoMeans")}</p> : null}
		</section>
	);
}
