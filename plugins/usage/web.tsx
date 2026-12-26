// Web facet for `ronsanzone.usage`: contributes the `Usage` session split pane (`~side/ronsanzone.usage.pane`)
// and `Your preferences -> Usage` ("Enable usage pane").
// Only shows the `This instance | All instances` switch and remote server status badge when another plugin
// contributes to `UsageExporters` (`remoteAvailable`). No plugin of this catalog does.

import { IconButton, SegmentedControl, Stack } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	type SessionId,
	Translations,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import {
	CheckRow,
	type Command,
	command,
	ErrorLine,
	type Held,
	pageHold,
	RefreshIcon,
	RowList,
	RowNote,
	SettingsIcon,
	useAction,
	useCommand,
	useEvents,
	useHeld,
	useMe,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { preferenceSection, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type SessionPart,
	SessionParts,
	type SideCommandsProps,
	type SidePartProps,
	sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LoadingStatus } from "../../shared/loading-status/loading-status.tsx";
import { closableSidePaneIds } from "../../shared/pane-close/pane-close.ts";
import { type SendTarget, usePaneSend } from "../../shared/send-to-agent/send-to-agent.tsx";
import {
	CacheRebillDiagnosticsCard,
	UsageCachingChart,
	type UsageCard,
	UsageCardActions,
	UsageTokenChart,
} from "./charts.tsx";
import {
	messages,
	UsageAdmin,
	type UsageLiveStatus,
	UsagePaneClose,
	UsagePanePreference,
	type UsageReport,
	type UsageScope,
	type UsageWindowDays,
} from "./contract.ts";
import { UsagePane, UsageScopeSlot, UsageWindowSlot } from "./contract.web.ts";
import { UsageIcon } from "./icon.tsx";
import { usagePlugin } from "./plugin.ts";
import styles from "./usage.module.css";

export {
	assignRouteColors,
	CacheRebillDiagnosticsCard,
	providerModelColor,
	UsageCachingChart,
	UsageTokenChart,
} from "./charts.tsx";
export { UsageIcon } from "./icon.tsx";

const STATUS_READ = ["status"] as const;
const CURRENT_PREFS = ["current"] as const;
// The tab-name reporter is mounted for background tabs too; the pane content need not stay mounted.
const CLOSE_READ = [] as const;

function PaneCloseWatcher({ session }: { readonly session: SessionId }) {
	const tabs = useSessionTabs();
	const hold = useHeld(UsagePaneClose, tabs ? { session } : undefined, CLOSE_READ);
	const read = hold.kind === "ready" ? hold.held.can.read : undefined;
	useEvents(read?.requested, () => {
		if (!tabs) return;
		const ids = closableSidePaneIds(tabs.views, UsagePane.part);
		if (ids.length > 0) tabs.close(ids);
	});
	return null;
}

export const OpenUsagePaneCommand: Command = {
	id: usagePlugin.id("open-pane"),
	title: messages.message("commandOpenPane"),
	icon: UsageIcon,
};

export const OpenUsageSettingsCommand: Command = {
	id: usagePlugin.id("open-settings"),
	title: messages.message("commandOpenSettings"),
	icon: SettingsIcon,
};

function UsageSessionCommands({ open }: SideCommandsProps<undefined>) {
	useCommand(OpenUsagePaneCommand, () => open());
	return null;
}

function makeUsageSidePart(inMenu: boolean): SessionPart {
	return sidePart({
		token: UsagePane,
		title: messages.message("paneTitle"),
		icon: UsageIcon,
		component: UsageSidePane,
		tabName: PaneCloseWatcher,
		route: { parse: () => ({ value: undefined, inner: [] }), format: () => [] },

		opens: inMenu ? "menu" : "open",
		...(inMenu ? { commands: UsageSessionCommands } : {}),
	});
}

const USAGE_MENU_PARTS: readonly SessionPart[] = [makeUsageSidePart(true)];
const USAGE_HIDDEN_PARTS: readonly SessionPart[] = [makeUsageSidePart(false)];

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);

	let setMenuInParts: ((inMenu: boolean) => void) | undefined;
	contribute(host, usagePlugin.id("session-parts"), (contribSelf) => {
		let currentInMenu = true;
		const partsCell = contribSelf.writable<readonly SessionPart[]>(USAGE_MENU_PARTS);
		setMenuInParts = (inMenu) => {
			if (currentInMenu === inMenu) return;
			currentInMenu = inMenu;
			partsCell.set(inMenu ? USAGE_MENU_PARTS : USAGE_HIDDEN_PARTS);
		};
		contribSelf.contribute(SessionParts, partsCell);
	});

	const handleMenuChange = (on: boolean) => setMenuInParts?.(on);
	const UsagePageHold = () => <UsagePreferenceFollower onChange={handleMenuChange} />;
	pageHold(self, UsagePageHold);

	command(self, OpenUsagePaneCommand);
	command(self, OpenUsageSettingsCommand);

	preferenceSection(self, {
		name: "usage",
		title: messages.message("sectionTitle"),
		icon: UsageIcon,
		component: UsagePreferenceSection,
	});
});

function UsagePreferenceFollower({ onChange }: { readonly onChange: (enabled: boolean) => void }) {
	const me = useMe();
	const usageHold = useHeld(MyPreferences, { key: UsagePanePreference.name }, CURRENT_PREFS);

	let enabled = UsagePanePreference.default;
	if (
		usageHold.kind === "ready" &&
		usageHold.held.data.current !== null &&
		usageHold.held.data.current !== undefined
	) {
		enabled = readPreferenceValue(UsagePanePreference, usageHold.held.data.current);
	}

	useLayoutEffect(() => {
		onChange(enabled);
	}, [enabled, onChange]);

	const signedIn = me?.kind === "person";
	useCommand(OpenUsageSettingsCommand, signedIn ? () => openModalRoute(MeModalRoute, ["usage"]) : undefined);
	return null;
}

function UsagePreferenceSection() {
	const { t } = useMessages(messages);
	const [enabled, setEnabled] = usePreference(UsagePanePreference);
	const action = useAction();

	return (
		<div data-usage-settings="">
			<Stack gap="medium">
				<RowNote>{t("sectionLead")}</RowNote>
				<RowList>
					<CheckRow
						checked={enabled}
						data={{ "data-usage-pane-checkbox": "" }}
						description={t("usagePaneDescription")}
						disabled={action.pending}
						label={t("usagePaneLabel")}
						onChange={(next) => void action.run((ctx) => setEnabled(next, ctx))}
					/>
				</RowList>
				<ErrorLine text={action.error} />
			</Stack>
		</div>
	);
}

export function UsageSidePane(props?: Partial<SidePartProps<undefined>>) {
	const { t } = useMessages(messages);
	const hold = useHeld(UsageAdmin, {}, STATUS_READ);

	if (hold.kind === "unavailable") {
		return (
			<div className={styles.pane} data-usage-pane="unavailable">
				<div className={styles.paneInner}>
					<RowNote>{t("ownerOnly")}</RowNote>
				</div>
			</div>
		);
	}

	if (hold.kind === "loading") {
		return (
			<div className={styles.pane} data-usage-pane="loading">
				<div className={styles.paneInner}>
					<LoadingStatus label={t("loading")} />
				</div>
			</div>
		);
	}

	if (hold.kind === "failed") {
		return (
			<div className={styles.pane} data-usage-pane="failed">
				<div className={styles.paneInner}>
					<ErrorLine text={hold.error} />
				</div>
			</div>
		);
	}

	const sendTarget =
		props?.session && props.conversation ? { session: props.session, conversation: props.conversation } : undefined;
	return <UsageChartsView held={hold.held} sendTarget={sendTarget} status={hold.held.data.status} />;
}

type UsageClient = Held<typeof UsageAdmin, typeof STATUS_READ>["plain"];
type CachedReport = {
	readonly report: UsageReport;
	readonly queryKey: string;
	readonly expiresAt: number;
	readonly client: UsageClient;
	readonly owner: boolean;
};
const REPORT_TTL_MS = 60_000;

export function UsageChartsView({
	held,
	sendTarget,
	status,
}: {
	readonly sendTarget?: SendTarget | undefined;
	readonly held: Held<typeof UsageAdmin, typeof STATUS_READ>;
	readonly status: UsageLiveStatus;
}) {
	const { t } = useMessages(messages);
	const [storedScope, setStoredScope] = usePageSlot(UsageScopeSlot);
	const [windowDays, setWindowDays] = usePageSlot(UsageWindowSlot);
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const client = held.plain;
	const [result, setResult] = useState<CachedReport | null>(null);
	const report = result?.client === client && result.owner === owner ? result.report : undefined;
	const cache = useRef<{ client: UsageClient; owner: boolean; rows: Map<string, CachedReport> }>(null);
	const [loading, setLoading] = useState(false);
	const [queryError, setQueryError] = useState<string | null>(null);
	const inflightRef = useRef<AbortController | null>(null);

	// Only allow `all` scope when another plugin contributes to `UsageExporters`.
	const telemetryInstalled = status.remoteAvailable;
	const effectiveScope: UsageScope = telemetryInstalled && status.remoteConfigured ? storedScope : "instance";
	const queryKey = JSON.stringify([
		effectiveScope,
		windowDays,
		status.revision,
		status.remoteAvailable,
		status.remoteConfigured,
		status.remoteLabel,
	]);

	const runQuery = useCallback(
		(targetScope: UsageScope, targetWindow: UsageWindowDays, targetKey: string, force = false) => {
			inflightRef.current?.abort();
			if (cache.current?.client !== client || cache.current.owner !== owner) {
				cache.current = { client, owner, rows: new Map() };
			}
			const rows = cache.current.rows;
			const now = Date.now();
			const slot = `${targetScope}:${targetWindow}`;
			const prior = rows.get(slot);
			setQueryError(null);
			if (!force && prior?.queryKey === targetKey && prior.expiresAt > now) {
				setResult(prior);
				setLoading(false);
				return;
			}
			rows.delete(slot);
			const controller = new AbortController();
			inflightRef.current = controller;
			setLoading(true);
			void client
				.queryUsage(
					{ scope: targetScope, windowDays: targetWindow },
					withAbortSignal(controller.signal, BACKGROUND_CONTEXT),
				)
				.then(
					(result) => {
						if (controller.signal.aborted) return;
						const refreshedAt = Date.now();
						const day = 86_400_000;
						const entry = {
							report: result,
							queryKey: targetKey,
							expiresAt: Math.min(refreshedAt + REPORT_TTL_MS, (Math.floor(refreshedAt / day) + 1) * day),
							client,
							owner,
						};
						if (result.scope === targetScope && result.windowDays === targetWindow) {
							rows.set(slot, entry);
						}
						setResult(entry);
						setLoading(false);
					},
					(err: unknown) => {
						if (controller.signal.aborted) return;
						setQueryError(err instanceof Error ? err.message : String(err));
						setLoading(false);
					},
				);
		},
		[client, owner],
	);

	useEffect(() => {
		let active = true;
		// If this effect is immediately replaced (including Strict Mode's mount replay), do not start its request.
		queueMicrotask(() => {
			if (active) runQuery(effectiveScope, windowDays, queryKey);
		});
		return () => {
			active = false;
			inflightRef.current?.abort();
		};
	}, [effectiveScope, queryKey, runQuery, windowDays]);

	// A previous report can remain visible during a refresh. Share only the current result,
	// using its actual scope (the server can fall back to a local report).
	const canSendReport = result?.queryKey === queryKey && report?.windowDays === windowDays && !loading && !queryError;
	const send = usePaneSend(sendTarget);
	const snapshot = (card?: UsageCard) => {
		if (!report || !canSendReport) return null;
		const { totals } = report;
		const reportScope = t(report.scope === "all" ? "scopeAllInstances" : "scopeThisInstance");
		const number = new Intl.NumberFormat();
		const cost = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", currencyDisplay: "code" });
		const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
		const tokenTotals = t("sendUsageTotals", number.format(totals.total), number.format(totals.batches));
		const costTotal = totals.cost > 0 ? t("sendUsageCost", cost.format(totals.cost)) : null;
		const hitRate =
			totals.hitRatePercent === null ? null : t("sendUsageHitRate", number.format(totals.hitRatePercent));
		const lines =
			card === "tokens"
				? [t("tokenChartTitle"), tokenTotals, costTotal]
				: card === "caching"
					? [
							t("cacheChartTitle"),
							t(
								"sendCacheCounts",
								number.format(totals.cacheRead),
								number.format(totals.cacheWrite),
								number.format(totals.input),
							),
							hitRate,
						]
					: card === "rebills"
						? [t("rebillTitle"), t("sendRebillCount", report.cacheRebills.length)]
						: [tokenTotals, costTotal, hitRate];
		return [
			t("sendUsageScope", reportScope, report.windowDays),
			isDay(report.startDate) && isDay(report.endDate) ? `${report.startDate} – ${report.endDate}` : null,
			...lines,
		]
			.filter(Boolean)
			.join("\n");
	};
	const chartAction = (card: UsageCard, title: string) =>
		send({
			compact: true,
			source: t("paneTitle"),
			t,
			context: () => snapshot(card),
			disabled: !canSendReport,
			triggerLabel: t("sendChartLabel", title),
		});

	return (
		<section aria-label={t("paneTitle")} className={styles.pane} data-usage-pane="ready">
			<div className={styles.paneInner}>
				{/* The session tab/phone strip already names this pane. TitleRow would repeat that title. */}
				<header className={styles.paneHeader}>
					{telemetryInstalled && status.remoteLabel ? (
						<span className={styles.paneMeta} data-usage-remote-server="">
							{status.remoteLabel}
						</span>
					) : null}

					<div className={styles.paneControls}>
						<SegmentedControl.Root<`${UsageWindowDays}`>
							aria-label={t("windowLabel")}
							data-usage-window-switch=""
							density="compact"
							onValueChange={([next]) => {
								if (next === "7") setWindowDays(7);
								if (next === "30") setWindowDays(30);
							}}
							value={[`${windowDays}`]}
						>
							<SegmentedControl.Item data-usage-window="7" value="7">
								{t("window7d")}
							</SegmentedControl.Item>
							<SegmentedControl.Item data-usage-window="30" value="30">
								{t("window30d")}
							</SegmentedControl.Item>
						</SegmentedControl.Root>

						{telemetryInstalled ? (
							<SegmentedControl.Root<UsageScope>
								aria-label={t("scopeLabel")}
								data-usage-scope-switch=""
								density="compact"
								onValueChange={([next]) => {
									if (next === "instance" || (next === "all" && status.remoteConfigured)) setStoredScope(next);
								}}
								value={[effectiveScope]}
							>
								<SegmentedControl.Item data-usage-scope="instance" value="instance">
									{t("scopeThisInstance")}
								</SegmentedControl.Item>
								<SegmentedControl.Item data-usage-scope="all" disabled={!status.remoteConfigured} value="all">
									{t("scopeAllInstances")}
								</SegmentedControl.Item>
							</SegmentedControl.Root>
						) : null}

						<div className={styles.paneActions}>
							{send({
								compact: true,
								context: () => snapshot(),
								disabled: !canSendReport,
								source: t("paneTitle"),
								t,
							})}
							{telemetryInstalled ? (
								<span data-usage-open-telemetry="" style={{ display: "contents" }}>
									<IconButton
										aria-label={t("openTelemetrySettings")}
										density="compact"
										hierarchy="tertiary"
										onClick={() => openModalRoute(MeModalRoute, ["telemetry"])}
										title={t("openTelemetrySettings")}
									>
										<SettingsIcon />
									</IconButton>
								</span>
							) : null}

							<span data-usage-refresh="" style={{ display: "contents" }}>
								<IconButton
									aria-label={t("refreshAction")}
									density="compact"
									disabled={loading}
									hierarchy="tertiary"
									onClick={() => runQuery(effectiveScope, windowDays, queryKey, true)}
									title={t("refreshAction")}
								>
									<RefreshIcon />
								</IconButton>
							</span>
						</div>
					</div>
				</header>

				{queryError ? <ErrorLine text={queryError} /> : null}

				<LoadingStatus label={loading ? t(report ? "refreshing" : "loading") : undefined} />
				<div aria-busy={loading} className={styles.report} data-usage-report="">
					{report ? (
						<UsageCardActions.Provider
							value={{
								tokens: chartAction("tokens", t("tokenChartTitle")),
								caching: chartAction("caching", t("cacheChartTitle")),
								rebills: chartAction("rebills", t("rebillTitle")),
							}}
						>
							<UsageTokenChart report={report} />
							<UsageCachingChart report={report} />
							<CacheRebillDiagnosticsCard rebills={report.cacheRebills} />
							<footer className={styles.paneFootnotes}>
								<p className={styles.footnote}>{t("partialDayFootnote")}</p>
								<p className={styles.footnote}>{t("retentionFootnote")}</p>
							</footer>
						</UsageCardActions.Provider>
					) : null}
				</div>
			</div>
		</section>
	);
}
