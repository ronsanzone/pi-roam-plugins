// In a session's transcript: an automation of it paused itself, or was to run once and failed.
import { Link, Notice } from "@earendil-works/elanor-react";
import { useLinkHref } from "@earendil-works/pi-roam/v1/web";
import styles from "./automations.module.css";
import type { Trouble } from "./contract.ts";
import { appPath } from "./places.ts";
import { useWords } from "./words.ts";

export function TroubleBody({ entry }: { readonly entry: { readonly data: Trouble } }) {
	const { automation, name, why, said } = entry.data;
	const { t } = useWords();
	const href = useLinkHref();
	return (
		<Notice.Root defaultOpen live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title>{t("troubleEntry", name, `${why[0]!.toLowerCase()}${why.slice(1)}`)}</Notice.Title>
			<Notice.Detail>
				{said === "" ? null : <p className={styles.said}>{said}</p>}
				<Link href={href(appPath(automation))}>{t("openAutomation")}</Link>
			</Notice.Detail>
		</Notice.Root>
	);
}
