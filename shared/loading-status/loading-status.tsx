import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./loading-status.module.css";

/** A labelled indeterminate wait. Omit the label to keep an empty live region between requests. */
export function LoadingStatus({
	label,
	className,
}: {
	readonly label?: string | undefined;
	readonly className?: string;
}) {
	return (
		<output className={className ? `${styles.output} ${className}` : styles.output}>
			{label ? (
				<span className={styles.label}>
					<WorkingMark working />
					{label}
				</span>
			) : null}
		</output>
	);
}
