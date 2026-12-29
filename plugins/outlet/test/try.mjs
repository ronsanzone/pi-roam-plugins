#!/usr/bin/env node
// Pairs as an app over the outlet, says hello, asks for a complete and prints what streams. Usage:
//   node test/try.mjs <port>
// Allow the code in Roam's page when the card appears.
import { WebSocket } from "ws";

const port = process.argv[2];
if (port === undefined || !/^\d+$/.test(port)) {
	console.error("Usage: node test/try.mjs <port>");
	process.exit(1);
}
const base = `http://127.0.0.1:${port}`;
const app = "Outlet try";
const folder = process.cwd();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const posted = await fetch(`${base}/x/ronsanzone.outlet/pair`, {
	method: "POST",
	headers: { "content-type": "application/json" },
	body: JSON.stringify({ app }),
});
if (!posted.ok) {
	console.error(`Pairing failed: HTTP ${posted.status} ${await posted.text()}`);
	process.exit(1);
}
const { pair, code } = await posted.json();
console.log(`${app} wants to use this Pi (${base}).`);
console.log(`Code: ${code}`);
console.log("Allow it in Roam's page; waiting…");

let token;
for (;;) {
	await sleep(500);
	const answer = await fetch(`${base}/x/ronsanzone.outlet/pair/${pair}`);
	if (!answer.ok) {
		console.error(`Pairing poll failed: HTTP ${answer.status}`);
		process.exit(1);
	}
	const state = await answer.json();
	if (state.state === "waiting") continue;
	if (state.state === "allowed") {
		token = state.token;
		break;
	}
	console.error(state.state === "refused" ? "Refused." : "The pair is gone.");
	process.exit(1);
}

const socket = new WebSocket(`ws://127.0.0.1:${port}/x/ronsanzone.outlet/socket`, {
	headers: { authorization: `Bearer ${token}` },
});
socket.on("message", (data) => {
	const frame = JSON.parse(String(data));
	switch (frame.t) {
		case "ready": {
			const current =
				frame.model === null ? "no model" : `${frame.model.provider}/${frame.model.model} (${frame.model.name})`;
			console.log(`\nSession ${frame.session} on ${current}; ${frame.models.length} model(s).`);
			console.log("\n> complete:");
			socket.send(
				JSON.stringify({
					t: "complete",
					id: "try-1",
					system: "You are concise.",
					content: "Say hello in three words.",
				}),
			);
			break;
		}
		case "delta":
			if (frame.kind === "text") process.stdout.write(frame.text);
			else process.stdout.write(`\n[${frame.kind}] ${frame.text}`);
			break;
		case "done":
			console.log(`\n\n[done]${frame.text === undefined ? "" : ` text=${JSON.stringify(frame.text)}`}`);
			socket.close();
			process.exit(0);
			break;
		case "failed":
			console.error(`\n\n[failed] ${frame.why}`);
			socket.close();
			process.exit(1);
			break;
		default:
			break;
	}
});
socket.on("open", () => {
	socket.send(
		JSON.stringify({
			t: "hello",
			app,
			version: "0.1.0",
			folder,
			tools: [],
		}),
	);
});
socket.on("error", (error) => {
	console.error(`Socket error: ${error.message}`);
	process.exit(1);
});
setTimeout(() => {
	console.error("Timed out waiting for the complete.");
	process.exit(1);
}, 120_000).unref();
