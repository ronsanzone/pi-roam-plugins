import type { FileChange } from "./types.ts";

/** Lists, settings and pictures: what a change does to them follows from its code. */
const DATA =
	/\.(jsonc?|json5|ya?ml|toml|lock|ini|cfg|conf|properties|env|xml|plist|svg|csv|tsv|txt|snap)$|(^|\/)\.[^/]+$|(^|\/)(LICENSE|CODEOWNERS|BUN_VERSION)$/i;
const PROSE = /\.(md|mdx|rst|adoc)$/i;

/** How much there is to read in files, for what to read next: lines of code, then documents and tests, and data last. */
export function toRead(files: FileChange[]): number {
	return files.reduce((sum, f) => {
		const lines = f.add + f.del;
		if (f.noise) return sum;
		// Far below any code, yet in an order among themselves.
		if (DATA.test(f.path)) return sum + lines / 1e6;
		return sum + (f.test || PROSE.test(f.path) ? lines / 1e3 : lines);
	}, 0);
}
