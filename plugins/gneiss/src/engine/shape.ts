/** As much of JSON Schema as we ask in. */
export interface Schema {
	type?: string;
	description?: string;
	const?: unknown;
	enum?: unknown[];
	anyOf?: Schema[];
	properties?: { [name: string]: Schema };
	required?: string[];
	items?: Schema;
	minItems?: number;
	maxItems?: number;
	maxLength?: number;
}

/** Where what a model handed in is not of the shape it was asked for, in words it can act on. */
export function misshapen(value: unknown, schema: Schema): string[] {
	const wrong: string[] = [];
	const shape = (value: unknown, schema: Schema, at: string): boolean => {
		const say = (why: string) => {
			wrong.push(`${at || "script"}: ${why}`);
			return false;
		};
		if (schema.anyOf) {
			const kind = (value as { kind?: string } | undefined)?.kind;
			const one = schema.anyOf.find((s) => s.properties?.kind?.const === kind);
			return one ? shape(value, one, at) : say(`no scene kind "${kind}"`);
		}
		if (schema.const !== undefined) return value === schema.const || say(`must be ${schema.const}`);
		if (schema.enum && !schema.enum.includes(value)) return say(`one of ${schema.enum.join(", ")}`);
		if (schema.type === "string") {
			if (typeof value !== "string") return say("text is missing");
			return (
				value.length <= (schema.maxLength ?? 1e9) ||
				say(`"${value}" has ${value.length} characters, at most ${schema.maxLength} fit`)
			);
		}
		if (schema.type === "integer") return Number.isInteger(value) || say("a whole number is missing");
		if (schema.type === "boolean") return typeof value === "boolean" || say("true or false is missing");
		if (schema.type === "array") {
			if (!Array.isArray(value)) return say("a list is missing");
			if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? 1e9))
				return say(`${value.length} given, ${schema.minItems} to ${schema.maxItems} fit`);
			return value.map((v, i) => shape(v, schema.items ?? {}, `${at}[${i}]`)).every(Boolean);
		}
		if (typeof value !== "object" || value === null) return say("is missing");
		const here = value as Record<string, unknown>;
		return Object.entries(schema.properties ?? {})
			.map(
				([k, s]) =>
					(here[k] === undefined && !schema.required?.includes(k)) || shape(here[k], s, at ? `${at}.${k}` : k),
			)
			.every(Boolean);
	};
	shape(value, schema, "");
	return wrong;
}
