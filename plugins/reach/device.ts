// This browser as a device that takes notifications: whether it can, its subscription, turning it on and off.
import { APP, type Subscription, WORKER_PATH, WORKER_SCOPE } from "./contract.ts";

/** Where this browser keeps its device's id: the list names no addresses. */
export const HERE = "ronsanzone.reach.device";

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

/** Our script for `scope`. Another worker of the origin (Roam's own) answers for a scope with none of its own. */
async function scriptFor(scope: string): Promise<ServiceWorkerRegistration | undefined> {
	const found = await navigator.serviceWorker.getRegistration(scope);
	return found !== undefined && new URL(found.scope).pathname === scope ? found : undefined;
}

/** What the script's addresses begin with: `APP` in Roam's app on Android, and in a tab once the app has its script. */
async function front(): Promise<string> {
	const inApp = location.pathname.startsWith(`${APP}/`);
	return inApp || (await scriptFor(APP + WORKER_SCOPE)) !== undefined ? APP : "";
}

const registered = async () => scriptFor((await front()) + WORKER_SCOPE);

/** The endpoint this browser is subscribed at; `null`: none. */
export async function endpointHere(): Promise<string | null> {
	return (await (await registered())?.pushManager.getSubscription())?.endpoint ?? null;
}

/** Whether this is Roam's app on Android and the device still gets its notifications from before the app had a script. */
export async function isBeforeApp(): Promise<boolean> {
	if (blocker() !== undefined || Notification.permission !== "granted" || (await front()) === "") return false;
	return ((await (await scriptFor(WORKER_SCOPE))?.pushManager.getSubscription()) ?? null) !== null;
}

/** Ends what `isBeforeApp` found, and its script. */
export async function dropOld(): Promise<void> {
	const old = await scriptFor(WORKER_SCOPE);
	await (await old?.pushManager.getSubscription())?.unsubscribe();
	await old?.unregister();
}

/** Subscribes this browser, signed for by `publicKey`. Its permission is asked for before, at the press. */
export async function subscribe(publicKey: string): Promise<Subscription> {
	const at = await front();
	const registration = await navigator.serviceWorker.register(at + WORKER_PATH, { scope: at + WORKER_SCOPE });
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
	await (await (await registered())?.pushManager.getSubscription())?.unsubscribe();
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
