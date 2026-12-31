// Reminders as this server has them: one helper for everyone who looks, asked again whenever something changes.
import { type FacetHost, invalid, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Board, Change, NewReminder, Reminder } from "./contract.ts";
import { Helper } from "./helper.ts";
import { messages } from "./messages.ts";
import { applePlugin } from "./plugin.ts";

const AGAIN_MS = 5_000;
/** One change is often told several times. */
const SETTLE_MS = 150;
const NOTHING: Board = { access: "starting", trouble: "", lists: [], usual: null, reminders: [] };

export const Reminders = applePlugin.local("board", {
	version: 1,
	params: {},
	members: {
		board: Board,
		read: method(obj({}), Board),
		add: method(NewReminder, Reminder),
		change: method(Change, Reminder),
		ask: method(obj({})),
	},
});

const failed = (error: unknown) => {
	const why = (error as Error).message;
	return invalid("args", `Reminders: ${why}`, { message: messages.message("failed", why) });
};

export function serveReminders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Reminders, (_params, self) => {
		const board = self.writable<Board>(NOTHING);
		let helper: Promise<Helper> | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let asking = false;
		let ended = false;

		const show = (next: Board) => {
			if (!ended) board.set(next);
		};
		const read = async (): Promise<Board> => {
			const answer = await (await start()).ask<Omit<Board, "trouble">>("read");
			const now: Board = { ...answer, trouble: "", access: asking ? "asking" : answer.access };
			show(now);
			return now;
		};
		const soon = (ms: number) => {
			if (ended) return;
			clearTimeout(timer);
			timer = setTimeout(() => void read().catch(broke), ms);
		};
		const broke = (error: unknown) => {
			show({ ...board.value, access: "broken", trouble: (error as Error).message });
			soon(AGAIN_MS);
		};
		const start = () => {
			if (ended) return Promise.reject(new Error("the plugin stopped"));
			helper ??= Helper.start(
				() => soon(SETTLE_MS),
				() => {
					helper = undefined;
					soon(AGAIN_MS);
				},
			).catch((error) => {
				helper = undefined;
				throw error;
			});
			return helper;
		};
		const write = async (what: "add" | "change", params: object): Promise<Reminder> => {
			try {
				const reminder = await (await start()).ask<Reminder>(what, params);
				// So who wrote it sees it at once, before Reminders tells everyone.
				await read();
				return reminder;
			} catch (error) {
				throw failed(error);
			}
		};

		self.open(
			async () => void read().catch(broke),
			() => {
				ended = true;
				clearTimeout(timer);
				void helper?.then((each) => each.end()).catch(() => {});
			},
		);
		return {
			board: self.derive([board], ([now]) => now),
			read: () =>
				read().catch((error) => {
					throw failed(error);
				}),
			add: (given) => write("add", given),
			change: (given) => write("change", given),
			ask: async () => {
				if (asking) return null;
				asking = true;
				show({ ...board.value, access: "asking" });
				// Not waited for: a person has to walk to the Mac first.
				void start()
					.then((each) => each.ask("ask", {}, true))
					.catch(broke)
					.finally(() => {
						asking = false;
						soon(0);
					});
				return null;
			},
		};
	});
}
