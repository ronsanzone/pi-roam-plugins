// A run in the session's transcript, under the routine's name: that it was due, and what it asked, folded away.
import { Text } from "@earendil-works/elanor-react";
import styles from "./automations.module.css";
import type { Woken } from "./contract.ts";
import { useWords } from "./words.ts";

export function WokenBody({ entry }: { readonly entry: { readonly data: Woken } }) {
	const { due, late, manual, instruction } = entry.data;
	const { t, moment } = useWords();
	return (
		<div className={styles.woken}>
			<Text>
				{[manual ? t("byHand") : moment(due), ...(late > 0 ? [t("ranLate", String(late))] : [])].join(" · ")}
			</Text>
			<details>
				<summary>{t("showInstruction")}</summary>
				<p className={styles.instruction}>{instruction}</p>
			</details>
		</div>
	);
}
