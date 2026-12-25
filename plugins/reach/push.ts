// Web Push without a package: a message encrypted for one browser (RFC 8291, aes128gcm), signed so the push service knows
// this server (VAPID, RFC 8292), and posted to it (RFC 8030). The push service carries it and can't read it.
//
// From Pi Pocket (github.com/TannerMidd/pi-pocket, src/server/push.ts), Copyright (c) 2026 Tanner Middleton, under the
// MIT License: see THIRD-PARTY.md.
import { createCipheriv, createECDH, createHash, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

export type PushKeys = { p256dh: string; auth: string };
export type PushSubscriptionJson = { endpoint: string; keys: PushKeys };
/** `publicKey`: base64url uncompressed P-256 point (65 bytes); `privateKey`: base64url 32-byte scalar. */
export type VapidKeys = { publicKey: string; privateKey: string };
export type PushMessage = { title: string; body: string; url: string; tag?: string };
export type Urgency = "very-low" | "low" | "normal" | "high";

/** Apple refuses an address that isn't one a person could write to. */
const DEFAULT_SUBJECT = "https://github.com/ronsanzone/pi-roam-plugins";
const DEFAULT_RECORD_SIZE = 4096;
const MAX_BODY = 1000;
const MAX_TITLE = 200;

function hmac(key: Buffer, ...data: Buffer[]): Buffer {
	const mac = createHmac("sha256", key);

	for (const part of data) {
		mac.update(part);
	}

	return mac.digest();
}

/** Decode base64url (padding and standard base64 characters tolerated, as some browsers send them). */
function decode(value: string): Buffer {
	return Buffer.from(value.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"), "base64url");
}

/** Left-pad a big-endian scalar to 32 bytes (a private key can have leading zero bytes). */
function pad32(value: Buffer): Buffer {
	return value.length >= 32 ? value : Buffer.concat([Buffer.alloc(32 - value.length), value]);
}

export function generateVapidKeys(): VapidKeys {
	const ecdh = createECDH("prime256v1");

	ecdh.generateKeys();

	return {
		publicKey: ecdh.getPublicKey().toString("base64url"),
		privateKey: pad32(ecdh.getPrivateKey()).toString("base64url"),
	};
}

/** RFC 8291 aes128gcm body for one record. `salt` and `serverKeys` are only for tests; normally random. */
export function encryptPayload(
	plaintext: Buffer | string,
	keys: PushKeys,
	options: {
		salt?: Buffer;
		serverKeys?: { publicKey: Buffer; privateKey: Buffer };
		recordSize?: number;
	} = {},
): Buffer {
	const data = typeof plaintext === "string" ? Buffer.from(plaintext, "utf8") : plaintext;
	const uaPublic = decode(keys.p256dh);
	const authSecret = decode(keys.auth);

	if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
		throw new Error("p256dh must be an uncompressed P-256 point");
	}

	if (authSecret.length !== 16) {
		throw new Error("auth must be 16 bytes");
	}

	const recordSize = options.recordSize ?? DEFAULT_RECORD_SIZE;

	if (data.length + 1 + 16 > recordSize) {
		throw new Error(`push payload too large: ${data.length} bytes does not fit one ${recordSize}-byte record`);
	}

	const salt = options.salt ?? randomBytes(16);

	if (salt.length !== 16) {
		throw new Error("salt must be 16 bytes");
	}

	const ecdh = createECDH("prime256v1");

	if (options.serverKeys === undefined) {
		ecdh.generateKeys();
	} else {
		ecdh.setPrivateKey(options.serverKeys.privateKey);
	}

	const asPublic = ecdh.getPublicKey();
	const ecdhSecret = ecdh.computeSecret(uaPublic);

	const prkKey = hmac(authSecret, ecdhSecret);
	const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), uaPublic, asPublic]);
	const ikm = hmac(prkKey, keyInfo, Buffer.from([1]));
	const prk = hmac(salt, ikm);
	const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "latin1")).subarray(0, 16);
	const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "latin1")).subarray(0, 12);

	const cipher = createCipheriv("aes-128-gcm", cek, nonce);
	const padded = Buffer.concat([data, Buffer.from([2])]);
	const ciphertext = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

	const header = Buffer.alloc(16 + 4 + 1);

	salt.copy(header, 0);
	header.writeUInt32BE(recordSize, 16);
	header.writeUInt8(asPublic.length, 20);

	return Buffer.concat([header, asPublic, ciphertext]);
}

/** The Authorization header value `vapid t=<jwt>, k=<publicKey>` for an endpoint (ES256, raw r||s signature). */
export function vapidAuthorization(endpoint: string, vapid: VapidKeys, subject: string, now = Date.now()): string {
	const publicKey = decode(vapid.publicKey);

	if (publicKey.length !== 65 || publicKey[0] !== 0x04) {
		throw new Error("VAPID public key must be an uncompressed P-256 point");
	}

	const key = createPrivateKey({
		key: {
			kty: "EC",
			crv: "P-256",
			x: publicKey.subarray(1, 33).toString("base64url"),
			y: publicKey.subarray(33, 65).toString("base64url"),
			d: pad32(decode(vapid.privateKey)).toString("base64url"),
		},
		format: "jwk",
	});
	const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
	const claims = {
		aud: new URL(endpoint).origin,
		exp: Math.floor(now / 1000) + 12 * 60 * 60,
		sub: subject,
	};
	const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
	const signingInput = `${header}.${payload}`;
	const signature = sign("sha256", Buffer.from(signingInput), { key, dsaEncoding: "ieee-p1363" });

	return `vapid t=${signingInput}.${signature.toString("base64url")}, k=${publicKey.toString("base64url")}`;
}

/** A Topic header value (at most 32 base64url characters) for a tag; long or unusual tags are hashed. */
function topicFor(tag: string): string {
	if (/^[A-Za-z0-9_-]{1,32}$/.test(tag)) {
		return tag;
	}

	return createHash("sha256").update(tag).digest("base64url").slice(0, 32);
}

function clip(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** POST an encrypted message to the push service. Resolves to the HTTP status. */
export async function sendPush(
	subscription: PushSubscriptionJson,
	message: PushMessage,
	vapid: VapidKeys,
	options: { subject?: string; ttl?: number; urgency?: Urgency; fetch?: typeof fetch } = {},
): Promise<number> {
	const payload: PushMessage = {
		title: clip(message.title, MAX_TITLE),
		body: clip(message.body, MAX_BODY),
		url: message.url,
	};

	if (message.tag !== undefined) {
		payload.tag = message.tag;
	}

	const body = encryptPayload(JSON.stringify(payload), subscription.keys);
	const headers: Record<string, string> = {
		"Content-Encoding": "aes128gcm",
		"Content-Type": "application/octet-stream",
		TTL: String(options.ttl ?? 24 * 60 * 60),
		Urgency: options.urgency ?? "normal",
		Authorization: vapidAuthorization(subscription.endpoint, vapid, options.subject ?? DEFAULT_SUBJECT),
	};

	if (message.tag !== undefined && message.tag !== "") {
		headers.Topic = topicFor(message.tag);
	}

	const doFetch = options.fetch ?? fetch;
	const response = await doFetch(subscription.endpoint, {
		method: "POST",
		headers,
		body: new Uint8Array(body),
	});

	await response.arrayBuffer().catch(() => undefined);

	return response.status;
}

/**
 * The push services browsers use: Chrome and other Chromium browsers (FCM), Firefox, Edge, and Safari. The person
 * subscribing picks the endpoint, and the server posts to it: any other host would let them aim the server at
 * addresses only it can reach.
 */
const PUSH_HOSTS = [
	/^fcm\.googleapis\.com$/,
	/^android\.googleapis\.com$/,
	/(^|\.)push\.services\.mozilla\.com$/,
	/(^|\.)notify\.windows\.com$/,
	/(^|\.)push\.apple\.com$/,
];

/** Throw a clear Error unless the subscription looks like one a browser produced. */
export function validateSubscription(subscription: PushSubscriptionJson): PushSubscriptionJson {
	const value = subscription as Partial<PushSubscriptionJson> | null | undefined;

	if (value === null || typeof value !== "object") {
		throw new Error("subscription must be an object");
	}

	if (typeof value.endpoint !== "string") {
		throw new Error("subscription endpoint is missing");
	}

	let url: URL;

	try {
		url = new URL(value.endpoint);
	} catch {
		throw new Error("subscription endpoint is not a valid URL");
	}

	if (url.protocol !== "https:") {
		throw new Error("subscription endpoint must be an https URL");
	}

	if (
		url.port !== "" ||
		url.username !== "" ||
		url.password !== "" ||
		!PUSH_HOSTS.some((host) => host.test(url.hostname))
	) {
		throw new Error(`${url.host} is not a browser push service`);
	}

	const keys = value.keys;

	if (keys === null || typeof keys !== "object" || typeof keys.p256dh !== "string" || typeof keys.auth !== "string") {
		throw new Error("subscription keys.p256dh and keys.auth are required");
	}

	const p256dh = decode(keys.p256dh);

	if (p256dh.length !== 65 || p256dh[0] !== 0x04) {
		throw new Error("subscription keys.p256dh must be a 65-byte uncompressed P-256 public key");
	}

	if (decode(keys.auth).length !== 16) {
		throw new Error("subscription keys.auth must be 16 bytes");
	}

	return { endpoint: value.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}
