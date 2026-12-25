// What the coordinator offers to start: one press starts it. The same rows in the Overview and, boxed, in the chat, where
// they stay as the record of what the person chose.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { CheckIcon, CloseSmallIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Offer } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./projects.module.css";
import type { Planned } from "./use-plan.ts";

export function useOfferActions({ held }: Planned) {
	const action = useAction(held);
	const steer = held.can.steer;
	return {
		can: steer !== undefined,
		pending: action.pending,
		error: action.error,
		start: (ids: readonly string[]) => void (steer && action.run((ctx) => steer.takeOffers({ ids: [...ids] }, ctx))),
		dismiss: (id: string) => void (steer && action.run((ctx) => steer.dismissOffers({ ids: [id] }, ctx))),
	};
}
type Actions = ReturnType<typeof useOfferActions>;

export function OfferRow({ offer, actions }: { readonly offer: Offer; readonly actions: Actions }) {
	const { t } = useMessages(messages);
	const { id, title, why, state } = offer;
	return (
		<div className={styles.offer} data-state={state}>
			<span className={styles.offerTitle}>{title}</span>
			<span className={styles.offerWhy}>{why}</span>
			<span className={styles.offerActs}>
				{state === "offered" && actions.can ? (
					<>
						<Button
							aria-label={`${t("start")}: ${title}`}
							className={styles.small}
							disabled={actions.pending}
							hierarchy="secondary"
							onClick={() => actions.start([id])}
						>
							{t("start")}
						</Button>
						<IconButton
							aria-label={`${t("dismiss")}: ${title}`}
							density="compact"
							disabled={actions.pending}
							hierarchy="tertiary"
							onClick={() => actions.dismiss(id)}
						>
							<CloseSmallIcon />
						</IconButton>
					</>
				) : state === "started" ? (
					<span className={styles.chosen}>
						<CheckIcon />
						{t("started")}
					</span>
				) : state === "dismissed" ? (
					<span className={styles.chosen}>{t("dismissed")}</span>
				) : null}
			</span>
		</div>
	);
}

/** The offers of one call, boxed in the chat. */
export function OffersCard({ planned, ids }: { readonly planned: Planned; readonly ids: readonly string[] }) {
	const { t } = useMessages(messages);
	const actions = useOfferActions(planned);
	const offers = planned.plan.offers.filter(({ id }) => ids.includes(id));
	const open = offers.filter(({ state }) => state === "offered");
	if (offers.length === 0) return null;
	return (
		<div className={styles.card} data-offers="">
			<div className={styles.cardHead}>{t("suggested")}</div>
			{offers.map((offer) => (
				<OfferRow actions={actions} key={offer.id} offer={offer} />
			))}
			{open.length > 1 && actions.can && (
				<div className={styles.cardFoot}>
					<Button
						className={styles.small}
						hierarchy="primary"
						onClick={() => actions.start(open.map(({ id }) => id))}
						pending={actions.pending}
					>
						{open.length === 2 ? t("startBoth") : t("startAll", String(open.length))}
					</Button>
				</div>
			)}
			<ErrorLine text={actions.error} />
		</div>
	);
}
