// Choices on their way to the server, by what they are for (a project): one call out at a time, and of the choices
// made meanwhile only the last is sent after it, so the last one made is the one kept. The lines live outside the
// picker that makes the choices: a call still out when it closes goes on, a picker opened again adds to the same line,
// and a refusal nobody was there to see is kept until someone is. Pure: no hooks, no page.

/** One key's choices. */
export type Line<V> = {
	/** What the server has: what the line was opened with, then each choice it took. */
	readonly kept: V;
	/** The choice out to the server. */
	readonly sending: { readonly value: V } | undefined;
	/** The newest choice made while one was out: the next to go. */
	readonly waiting: { readonly value: V } | undefined;
	/** Why the last choice was not kept, in the reader's words; gone with the next choice, or once read (`seen`). */
	readonly error: string | undefined;
};

/** What a line's reader shows: the newest choice while it is on its way, else what the server has. */
export const shownOf = <V>(line: Line<V>): V => {
	const newest = line.waiting ?? line.sending;
	return newest === undefined ? line.kept : newest.value;
};

export type LastWins<K, V> = {
	/** `key`'s line, the same object until it changes; `undefined` before anything opened or chose it. */
	read(key: K): Line<V> | undefined;
	/** Calls `changed` after every change of a line; answers what ends that. */
	subscribe(changed: () => void): () => void;
	/**
	 * Says what the server has for `key` now, as a picker reads it when it opens. Left alone while a choice is on its
	 * way: what is kept then is that choice's to say. A refusal stays to be read.
	 */
	open(key: K, kept: V): void;
	/** `key`'s refusal was read: it is let go. */
	seen(key: K): void;
	/**
	 * Chooses `value` for `key`. With no call out it is sent with `send`, and so is each newest choice made until it
	 * answers, one after another; with one out it waits its turn, in the place of any choice waiting before it, and the
	 * call that is out sends it. A refusal of the last choice is kept in `words`' words; an earlier one's is not, as
	 * that choice is no longer wanted. Resolves once nothing more of this call's is out; never rejects.
	 */
	choose(key: K, value: V, send: (value: V) => Promise<unknown>, words: (failure: unknown) => string): Promise<void>;
};

/** Lines of choices, each key's on its own (see the file's head). */
export function lastWins<K, V>(): LastWins<K, V> {
	const lines = new Map<K, Line<V>>();
	const listeners = new Set<() => void>();
	const put = (key: K, line: Line<V>) => {
		lines.set(key, line);
		for (const changed of [...listeners]) changed();
	};
	return {
		read: (key) => lines.get(key),
		subscribe: (changed) => {
			listeners.add(changed);
			return () => listeners.delete(changed);
		},
		open: (key, kept) => {
			const line = lines.get(key);
			if (line === undefined) put(key, { kept, sending: undefined, waiting: undefined, error: undefined });
			else if (line.sending === undefined && line.waiting === undefined && line.kept !== kept)
				put(key, { ...line, kept });
		},
		seen: (key) => {
			const line = lines.get(key);
			if (line?.error !== undefined) put(key, { ...line, error: undefined });
		},
		choose: async (key, value, send, words) => {
			const before = lines.get(key);
			put(key, { kept: before?.kept ?? value, sending: before?.sending, waiting: { value }, error: undefined });
			if (before?.sending !== undefined) return;
			for (let line = lines.get(key)!; line.waiting !== undefined; line = lines.get(key)!) {
				const sending = line.waiting;
				put(key, { ...line, sending, waiting: undefined });
				let error: string | undefined;
				let taken = true;
				try {
					await send(sending.value);
				} catch (failure) {
					taken = false;
					error = words(failure);
				}
				const after = lines.get(key)!;
				put(key, {
					kept: taken ? sending.value : after.kept,
					sending: undefined,
					waiting: after.waiting,
					// A newer choice waits: this one is no longer wanted, and neither is why it was refused.
					error: after.waiting === undefined ? error : undefined,
				});
			}
		},
	};
}
