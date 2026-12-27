// Choices on their way to the server: the last one made wins, one call out at a time, and a refusal is kept to be
// read, whoever is watching. Pure: the sends are the test's own, held and let go as it says.
import assert from "node:assert/strict";
import { it } from "node:test";
import { lastWins, shownOf } from "../saves.ts";

/** Sends the test holds: each waits until it is let through or refused. */
function sends() {
	const out: { readonly value: string; done(): void; refuse(why: string): void }[] = [];
	const send = (value: string) =>
		new Promise<void>((done, refuse) => {
			out.push({ value, done, refuse: (why) => refuse(new Error(why)) });
		});
	return { out, send, sent: () => out.map(({ value }) => value) };
}
const words = (failure: unknown) => `refused: ${(failure as Error).message}`;
/** Lets everything already queued run: the queue goes on in turns of its own. */
const turn = () => new Promise((done) => setImmediate(done));

it("sends quick choices one at a time and ends with the last one, the ones between never sent", async () => {
	const saves = lastWins<string, string>();
	const { out, send, sent } = sends();
	saves.open("p", "folder");
	const first = saves.choose("p", "star", send, words);
	void saves.choose("p", "heart", send, words);
	void saves.choose("p", "moon", send, words);
	await turn();
	// One call out; what shows is the newest choice, what is kept still the old.
	assert.deepEqual(sent(), ["star"]);
	assert.deepEqual(saves.read("p"), {
		kept: "folder",
		sending: { value: "star" },
		waiting: { value: "moon" },
		error: undefined,
	});
	assert.equal(shownOf(saves.read("p")!), "moon");
	out[0]!.done();
	await turn();
	assert.deepEqual(sent(), ["star", "moon"]);
	assert.equal(saves.read("p")!.kept, "star");
	out[1]!.done();
	await first;
	assert.deepEqual(saves.read("p"), { kept: "moon", sending: undefined, waiting: undefined, error: undefined });
	assert.deepEqual(sent(), ["star", "moon"]);
});

it("takes a choice made from a picker opened anew into the call already out, in the order made", async () => {
	const saves = lastWins<string, string>();
	const old = sends();
	const anew = sends();
	saves.open("p", "folder");
	const draining = saves.choose("p", "a", old.send, words);
	void saves.choose("p", "b", old.send, words);
	// Done, the picker opened again while `a` is still out: what the row says then is not what will be kept.
	saves.open("p", "folder");
	assert.equal(shownOf(saves.read("p")!), "b");
	// Its choice takes b's place, and resolves at once: the call that is out sends it after its own.
	await saves.choose("p", "c", anew.send, words);
	assert.deepEqual([old.sent(), anew.sent()], [["a"], []]);
	old.out[0]!.done();
	await turn();
	assert.deepEqual([old.sent(), anew.sent()], [["a", "c"], []]);
	old.out[1]!.done();
	await draining;
	assert.equal(saves.read("p")!.kept, "c");
});

it("keeps a refusal of the last choice to be read, and shows what the server kept", async () => {
	const saves = lastWins<string, string>();
	const { out, send } = sends();
	saves.open("p", "star");
	const changes: (string | undefined)[] = [];
	const stop = saves.subscribe(() => changes.push(saves.read("p")?.error));
	const draining = saves.choose("p", "heart", send, words);
	await turn();
	assert.equal(shownOf(saves.read("p")!), "heart");
	// Nobody watches any more (Done): the refusal still lands.
	stop();
	out[0]!.refuse("gone");
	await draining;
	assert.deepEqual(saves.read("p"), {
		kept: "star",
		sending: undefined,
		waiting: undefined,
		error: "refused: gone",
	});
	assert.equal(shownOf(saves.read("p")!), "star");
	// Told of the choice made and of its send; of nothing after it stopped listening.
	assert.deepEqual(changes, [undefined, undefined]);
	// The picker opened again reads it, with what the row has now; read, it is gone.
	saves.open("p", "star");
	assert.equal(saves.read("p")!.error, "refused: gone");
	saves.seen("p");
	assert.equal(saves.read("p")!.error, undefined);
});

it("still tries a choice made while an earlier one is refused, and forgets that refusal", async () => {
	const saves = lastWins<string, string>();
	const { out, send, sent } = sends();
	saves.open("p", "star");
	const draining = saves.choose("p", "heart", send, words);
	void saves.choose("p", "moon", send, words);
	await turn();
	out[0]!.refuse("busy");
	await turn();
	assert.deepEqual(sent(), ["heart", "moon"]);
	assert.equal(saves.read("p")!.error, undefined);
	out[1]!.done();
	await draining;
	assert.deepEqual(saves.read("p"), { kept: "moon", sending: undefined, waiting: undefined, error: undefined });
});

it("forgets a refusal with the next choice, and keeps each project's choices apart", async () => {
	const saves = lastWins<string, string>();
	const { out, send, sent } = sends();
	saves.open("p", "star");
	saves.open("q", "folder");
	const failing = saves.choose("p", "heart", send, words);
	await turn();
	out[0]!.refuse("no");
	await failing;
	const p = saves.choose("p", "moon", send, words);
	const q = saves.choose("q", "leaf", send, words);
	await turn();
	// Two projects, a call out for each.
	assert.deepEqual(sent(), ["heart", "moon", "leaf"]);
	assert.equal(saves.read("p")!.error, undefined);
	out[1]!.done();
	out[2]!.done();
	await Promise.all([p, q]);
	assert.deepEqual([saves.read("p")!.kept, saves.read("q")!.kept], ["moon", "leaf"]);
});

it("takes what the row has when a picker opens, unless a choice is still on its way", async () => {
	const saves = lastWins<string, string>();
	const { out, send } = sends();
	assert.equal(saves.read("p"), undefined);
	saves.open("p", "star");
	// The same line while nothing changes: a reader is told only of changes.
	assert.equal(saves.read("p"), saves.read("p"));
	let told = 0;
	saves.subscribe(() => told++);
	saves.open("p", "star");
	assert.equal(told, 0);
	// Changed elsewhere (another browser of the person's) while no picker was open.
	saves.open("p", "bell");
	assert.deepEqual([saves.read("p")!.kept, told], ["bell", 1]);
	const draining = saves.choose("p", "moon", send, words);
	await turn();
	// The row still says what it said before the call: no news to the line, which knows better.
	saves.open("p", "star");
	assert.deepEqual([saves.read("p")!.kept, shownOf(saves.read("p")!)], ["bell", "moon"]);
	out[0]!.refuse("no");
	await draining;
	// Refused: back to what was kept, not to what a stale row said meanwhile.
	assert.deepEqual([saves.read("p")!.kept, shownOf(saves.read("p")!)], ["bell", "bell"]);
});
