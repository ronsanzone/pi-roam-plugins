// Once in Roam's app on an Android home screen: a device turned on before the app had a script of its own is subscribed
// again with it. Without that Android shows its notifications as Chrome's, or not at all. Elsewhere it holds nothing.
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { MyDevices } from "./contract.ts";
import { dropOld, HERE, isBeforeApp, labelOf, subscribe } from "./device.ts";

const READ = ["publicKey", "devices"] as const;

export function AppMove() {
	const [isBefore, setIsBefore] = useState(false);
	useEffect(() => {
		isBeforeApp().then(setIsBefore, () => {});
	}, []);
	return isBefore ? <Move onDone={() => setIsBefore(false)} /> : null;
}

function Move({ onDone }: { readonly onDone: () => void }) {
	const hold = useHeld(MyDevices, {}, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { run } = useAction(held);
	const isReady = held !== undefined && held.data.publicKey !== "";
	const move = useEffectEvent(async () => {
		if (held === undefined) return;
		const { data, plain } = held;
		const old = localStorage.getItem(HERE);
		// Another person's in this browser, or removed: not this person's to turn on.
		if (old !== null && data.devices.some(({ id }) => id === old))
			await run(async (ctx) => {
				const subscription = await subscribe(data.publicKey);
				const { id } = await plain.add({ subscription, label: labelOf(navigator.userAgent) }, ctx);
				localStorage.setItem(HERE, id);
				if (id !== old) await plain.remove({ id: old }, ctx);
				// Last, so that a move cut off before is made again at the next start.
				await dropOld();
			});
		onDone();
	});
	useEffect(() => {
		if (isReady) void move();
	}, [isReady]);
	return null;
}
