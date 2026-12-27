// "+" at the title bar's end while only Chat is open on the closed phone: the strip of tabs is away then (duo.css), and
// this offers what its "+" did.
import { IconButton } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ChoiceRow,
	ErrorLine,
	RowList,
	RowSheet,
	useKindIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type SessionTabPick, type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { useRef, useState, useSyncExternalStore } from "react";
import { CLOSED } from "./columns.ts";
import { messages } from "./messages.ts";
import { duoPlugin } from "./plugin.ts";

const follow = (changed: () => void) => {
	const query = matchMedia(CLOSED);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
};

export function AddButton() {
	const tabs = useSessionTabs();
	const closed = useSyncExternalStore(follow, () => matchMedia(CLOSED).matches);
	if (!closed || tabs === undefined || tabs.views.length > 1) return null;
	const things = tabs.things.kind === "ready" ? tabs.things.rows : [];
	if (tabs.entries.length === 0 && things.length === 0 && tabs.make === undefined) return null;
	return (
		<TitleBarItem id={duoPlugin.id("add")}>
			<Add tabs={tabs} />
		</TitleBarItem>
	);
}

function Add({ tabs }: { readonly tabs: SessionTabs }) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const [open, setOpen] = useState(false);
	// What was picked, done once the sheet ended: it takes the history entry the sheet leaves.
	const picked = useRef<(() => void) | undefined>(undefined);
	const ended = () => {
		setOpen(false);
		const act = picked.current;
		picked.current = undefined;
		act?.();
	};
	const things = tabs.things.kind === "ready" ? tabs.things.rows : [];
	return (
		<>
			<IconButton aria-haspopup="dialog" aria-label={t("addView")} data-duo-add="" onClick={() => setOpen(true)}>
				<AddIcon />
				{things.length > 0 ? <span aria-hidden="true" data-duo-unopened="" /> : null}
			</IconButton>
			{open ? (
				<RowSheet Icon={AddIcon} line={null} onClose={ended} title={t("add")}>
					{({ close }) => {
						const pick = (what: SessionTabPick) => {
							picked.current = () => tabs.open(what);
							close();
						};
						return (
							<>
								<RowList>
									{tabs.entries.map(({ part, title, icon }) => (
										<ChoiceRow
											Icon={icon}
											key={part}
											name={title}
											onChoose={() => pick({ kind: "part", part })}
										/>
									))}
									{things.map(({ thing, name, kind }) => (
										<ChoiceRow
											Icon={iconOf(kind)}
											key={thing}
											name={name}
											onChoose={() => pick({ kind: "thing", thing })}
										/>
									))}
									{tabs.make === undefined ? null : (
										<ChoiceRow
											Icon={AddIcon}
											name={t("newThing")}
											onChoose={() => {
												picked.current = tabs.make;
												close();
											}}
										/>
									)}
								</RowList>
								{tabs.things.kind === "failed" ? (
									<ErrorLine text={`${t("thingsFailed")} ${tabs.things.error}`} />
								) : null}
							</>
						);
					}}
				</RowSheet>
			) : null}
		</>
	);
}
