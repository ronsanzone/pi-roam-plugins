// A moment, short.

const WHEN: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

export function When({ at }: { readonly at: number }) {
	const date = new Date(at);
	return <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, WHEN)}</time>;
}
