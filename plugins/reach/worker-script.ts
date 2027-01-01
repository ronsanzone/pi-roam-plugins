// The service worker that shows notifications, as the browser gets it. Roam's own worker (`/sw.js`) stays as it is: this
// one controls no page and keeps nothing.
import { APP, WORKER_SCOPE } from "./contract.ts";

export const WORKER_SCRIPT = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
	let message = {};
	try { message = event.data?.json() ?? {}; } catch {}
	event.waitUntil(self.registration.showNotification(message.title || "Pi Roam", {
		body: message.body || "",
		tag: message.tag,
		icon: "/icons/icon-192.png",
		data: { url: message.url || "/" },
	}));
});
self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const front = self.registration.scope.endsWith(${JSON.stringify(APP + WORKER_SCOPE)}) ? ${JSON.stringify(APP)} : "";
	const url = new URL(front + (event.notification.data?.url || "/"), self.location.origin);
	if (url.origin !== self.location.origin) return;
	event.waitUntil((async () => {
		const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
		const open = windows.find((each) => each.url === url.href);
		if (open) return open.focus();
		return self.clients.openWindow(url.href);
	})());
});
`;
