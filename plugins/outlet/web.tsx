// The pairing card on the page: while an app waits, its name, the code it shows, Allow and Refuse, shown at once on
// whatever page a person is on. Owners only (the object is admitted to them alone).
import { Button } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	createPortal,
	ErrorLine,
	type Held,
	pageHold,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { Pairing } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./outlet.module.css";

const WAITING = ["waiting"] as const;

export default defineFacet((_host, self) => {
	pageHold(self, PairingNotice);
	self.contribute(Translations, messages.translations);
});

function PairingNotice() {
	const held = useHeld(Pairing, {}, WAITING);
	if (held.kind !== "ready") return null;
	const waiting = held.held.data.waiting;
	if (waiting.length === 0) return null;
	return createPortal(
		<div className={styles.notice} data-outlet-notice="">
			{waiting.map((entry) => (
				<PairCard key={entry.pair} entry={entry} pairing={held.held.plain} />
			))}
		</div>,
		document.body,
	);
}

function PairCard({
	entry,
	pairing,
}: {
	readonly entry: { readonly pair: string; readonly app: string; readonly code: string; readonly login: string };
	readonly pairing: Held<typeof Pairing>["plain"];
}) {
	const { t } = useMessages(messages);
	const action = useAction(pairing);
	return (
		<section aria-label={t("wants", entry.app)} className={styles.card} data-outlet-card={entry.app} role="dialog">
			<h2 className={styles.title}>{t("wants", entry.app)}</h2>
			{entry.login !== "" && <p className={styles.from}>{t("overTailscale", entry.login)}</p>}
			<div className={styles.codeRow}>
				<span className={styles.codeLabel}>{t("code")}</span>
				<code className={styles.code}>{entry.code}</code>
			</div>
			<ErrorLine text={action.error} />
			<div className={styles.actions}>
				<Button
					disabled={action.pending}
					hierarchy="secondary"
					onClick={() => void action.run((ctx) => pairing.refuse({ pair: entry.pair }, ctx))}
				>
					{t("refuse")}
				</Button>
				<Button
					disabled={action.pending}
					hierarchy="primary"
					onClick={() => void action.run((ctx) => pairing.allow({ pair: entry.pair }, ctx))}
				>
					{t("allow")}
				</Button>
			</div>
		</section>
	);
}
