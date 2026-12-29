import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";

/** Copies under way, by machine and path: those who ask meanwhile wait for the same one. */
const placing = new Map<string, Promise<void>>();
const DAY_MS = 24 * 60 * 60_000;

/** Has the engine at `path` on a machine, whole or not at all: a half-written one must never be run. */
export async function engineAt(
	env: MachineHost["env"],
	machine: string,
	path: string,
	bytes: Promise<Uint8Array>,
	ctx: Context,
): Promise<void> {
	const there = await env.exists(path, ctx);
	if (there.ok && there.value) return;
	const key = `${machine} ${path}`;
	const copy = placing.get(key) ?? place(env, path, bytes, ctx).finally(() => placing.delete(key));
	placing.set(key, copy);
	await copy;
}

async function place(env: MachineHost["env"], path: string, bytes: Promise<Uint8Array>, ctx: Context): Promise<void> {
	const part = `${path}.${crypto.randomUUID()}`;
	const written = await env.writeFile(part, await bytes, ctx);
	const moved = written.ok ? await env.renameFile(part, path, ctx) : written;
	if (!moved.ok) {
		await env.remove(part, { force: true }, ctx);
		throw invalid("args", `gneiss: ${moved.error.message}`);
	}
	const listed = await env.listDir(path.slice(0, path.lastIndexOf("/")), ctx);
	if (!listed.ok) return;
	// Another Pi may use this folder too, with an engine of its own: only what has lain a day goes.
	const old = listed.value.filter(
		(f) => f.name.startsWith("engine-") && !path.endsWith(`/${f.name}`) && f.mtimeMs < Date.now() - DAY_MS,
	);
	for (const { path } of old) await env.remove(path, { force: true }, ctx);
}
