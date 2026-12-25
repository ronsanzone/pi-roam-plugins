// This browser as a device that takes notifications: whether it can, its subscription, turning it on and off.
import { type Subscription, WORKER_PATH, WORKER_SCOPE } from "./contract.ts";

/** Why this browser can't take notifications now; `undefined`: it can. */
export type Blocker = "insecure" | "homeScreen" | "unsupported" | "blocked";

export function blocker(): Blocker | undefined {
	if (!window.isSecureContext) return "insecure";
	if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
		// An iPad says it is a Mac, with fingers.
		const apple =
			/iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
		return apple ? "homeScreen" : "unsupported";
	}
	return Notification.permission === "denied" ? "blocked" : undefined;
}

/** What this device is called in the list. */
export function labelOf(agent: string): string {
	if (/iPhone/.test(agent)) return "iPhone";
	if (/iPad/.test(agent)) return "iPad";
	if (/Android/.test(agent)) return "Android";
	const system = /Mac/.test(agent) ? "Mac" : /Windows/.test(agent) ? "Windows" : "Linux";
	const browser = /Firefox/.test(agent)
		? "Firefox"
		: /Edg/.test(agent)
			? "Edge"
			: /Chrome/.test(agent)
				? "Chrome"
				: "Safari";
	return `${browser} on ${system}`;
}

const registered = () => navigator.serviceWorker.getRegistration(WORKER_SCOPE);

/** The endpoint this browser is subscribed at; `null`: none. */
export async function endpointHere(): Promise<string | null> {
	const registration = await registered();
	// Another worker of the origin (Roam's own) answers for a scope with none of its own.
	if (registration === undefined || !registration.scope.endsWith(WORKER_SCOPE)) return null;
	return (await registration.pushManager.getSubscription())?.endpoint ?? null;
}

/** Subscribes this browser, signed for by `publicKey`. Its permission is asked for before, at the press. */
export async function subscribe(publicKey: string): Promise<Subscription> {
	const registration = await navigator.serviceWorker.register(WORKER_PATH, { scope: WORKER_SCOPE });
	await active(registration);
	const options = { userVisibleOnly: true, applicationServerKey: publicKey };
	const subscription = await registration.pushManager.subscribe(options).catch(async (error: unknown) => {
		// One made for another key (a Roam set up anew) is in the way.
		const old = await registration.pushManager.getSubscription();
		if (old === null) throw error;
		await old.unsubscribe();
		return registration.pushManager.subscribe(options);
	});
	const { endpoint, keys } = subscription.toJSON();
	if (endpoint === undefined || keys?.p256dh === undefined || keys.auth === undefined)
		throw new Error("reach: the browser gave no keys");
	return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export async function unsubscribe(): Promise<void> {
	const registration = await registered();
	if (registration === undefined || !registration.scope.endsWith(WORKER_SCOPE)) return;
	await (await registration.pushManager.getSubscription())?.unsubscribe();
}

/** Once the worker runs: a subscription before that is refused. */
function active(registration: ServiceWorkerRegistration): Promise<void> {
	const worker = registration.active ?? registration.waiting ?? registration.installing;
	if (registration.active !== null || worker === null) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const look = () => {
			if (worker.state === "activated") resolve();
			else if (worker.state === "redundant") reject(new Error("reach: the notification script didn't start"));
		};
		worker.addEventListener("statechange", look);
		look();
	});
}
