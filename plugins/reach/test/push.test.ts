// What a push service and a browser get, checked from their side.
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { it } from "node:test";
import { generateVapidKeys, sendPush, validateSubscription } from "../push.ts";

const hmac = (key: Buffer, ...data: Buffer[]) => {
	const mac = createHmac("sha256", key);
	for (const part of data) mac.update(part);
	return mac.digest();
};

it("sends a message only the browser can read, signed by this server for that push service", async () => {
	const browser = createECDH("prime256v1");
	browser.generateKeys();
	const auth = randomBytes(16);
	const subscription = {
		endpoint: "https://web.push.apple.com/abc",
		keys: { p256dh: browser.getPublicKey().toString("base64url"), auth: auth.toString("base64url") },
	};
	const vapid = generateVapidKeys();
	let sent: { url: string; init: RequestInit } | undefined;
	const status = await sendPush(subscription, { title: "Brief", body: "Three meetings", url: "/", tag: "t" }, vapid, {
		fetch: (async (url: string, init: RequestInit) => {
			sent = { url, init };
			return new Response(null, { status: 201 });
		}) as typeof fetch,
	});
	assert.equal(status, 201);
	assert.equal(sent?.url, subscription.endpoint);

	// The browser's side of RFC 8291.
	const body = Buffer.from(sent!.init.body as Uint8Array);
	assert.ok(!body.includes("meetings"));
	const [salt, server, sealed] = [body.subarray(0, 16), body.subarray(21, 86), body.subarray(86)];
	const info = Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), server]);
	const ikm = hmac(hmac(auth, browser.computeSecret(server)), info, Buffer.from([1]));
	const prk = hmac(salt, ikm);
	const key = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
	const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
	const open = createDecipheriv("aes-128-gcm", key, nonce);
	open.setAuthTag(sealed.subarray(-16));
	const plain = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
	assert.deepEqual(JSON.parse(plain.subarray(0, -1).toString()), {
		title: "Brief",
		body: "Three meetings",
		url: "/",
		tag: "t",
	});

	// The push service's side of RFC 8292.
	const { Authorization } = sent!.init.headers as Record<string, string>;
	const [, token, publicKey] = /^vapid t=(.+), k=(.+)$/.exec(Authorization!)!;
	assert.equal(publicKey, vapid.publicKey);
	const [header, claims, signature] = token!.split(".");
	const said = JSON.parse(Buffer.from(claims!, "base64url").toString());
	assert.equal(said.aud, "https://web.push.apple.com");
	assert.match(said.sub, /^(https:|mailto:)/);
	const raw = Buffer.from(publicKey!, "base64url");
	const jwk = {
		kty: "EC",
		crv: "P-256",
		x: raw.subarray(1, 33).toString("base64url"),
		y: raw.subarray(33).toString("base64url"),
	};
	assert.ok(
		verify(
			"sha256",
			Buffer.from(`${header}.${claims}`),
			{ key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" },
			Buffer.from(signature!, "base64url"),
		),
	);
});

it("posts to browsers' push services alone", () => {
	const keys = { p256dh: generateVapidKeys().publicKey, auth: randomBytes(16).toString("base64url") };
	assert.ok(validateSubscription({ endpoint: "https://web.push.apple.com/x", keys }));
	for (const endpoint of ["http://web.push.apple.com/x", "https://127.0.0.1/x", "https://push.apple.com.evil.dev/x"])
		assert.throws(() => validateSubscription({ endpoint, keys }), endpoint);
});
