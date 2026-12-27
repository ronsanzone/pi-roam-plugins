// Answers for a component test's page (`componentPage`), in the place of what a test can't have: another company's
// service, a desktop app, an agent's run. The page is a real browser's on a real server, which says what the person may
// do and holds every object; the methods named here alone never reach it, and the test's own functions answer them.
import type { Contract, Implementation, ParamsOf } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";

type Methods = Record<string, (...args: never[]) => unknown>;

/**
 * Answers the page's calls of the methods in `answers` on every object of `Type`, held from now on: call it before
 * `render`; a function answers by the object's params. A method the person has no right to stays away, as the server says. Such a call is in no `page.calls.log`.
 */
export function answering<C extends Contract>(
	page: Pick<ComponentPage, "host">,
	Type: C,
	answers: Partial<Implementation<C>> | ((params: ParamsOf<C>) => Partial<Implementation<C>>),
): void {
	const { host } = page;
	const answered = <T extends object>(reference: T, params: ParamsOf<C>): T => {
		const own = new Map(Object.entries((typeof answers === "function" ? answers(params) : answers) as Methods));
		return new Proxy(reference, {
			get: (target, member) => {
				const value: unknown = Reflect.get(target, member, target);
				const answer = typeof member === "string" ? own.get(member) : undefined;
				return typeof value === "function" && answer !== undefined ? answer : value;
			},
		});
	};
	const hold = host.hold.bind(host);
	const get = host.get.bind(host);
	Object.assign(host, {
		hold: (...args: Parameters<typeof hold>) => {
			const reference = hold(...args);
			return args[0].name === Type.name ? answered(reference, args[1] as ParamsOf<C>) : reference;
		},
		get: async (...args: Parameters<typeof get>) => {
			const reference = await get(...args);
			return args[0].name === Type.name ? answered(reference, args[1] as ParamsOf<C>) : reference;
		},
	});
}
