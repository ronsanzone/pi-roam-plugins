import type { ReviewSource } from "../model/types.ts";

/** Where an agent finds the code of a review. A pull request's commits are in a clone of ours, not in its folder. */
export function whereIs({ kind, repo, base, head, scope }: ReviewSource): string {
	if (!head)
		return `The change is ${scope.kind === "uncommitted" ? "the uncommitted work" : "everything on this branch, committed or not,"} in ${repo}, against ${base}: read new code from the files, old code with \`git show ${base}:path\`, and the diff with \`git diff ${base} -- path\`. New files git was not told about are part of it.`;
	const at = kind === "pr" ? `git -C '${repo}'` : "git";
	return `The change is ${base}..${head} in ${repo}${kind === "pr" ? ", a bare clone with no files in it: change nothing there" : ". The working tree may be on another commit"}. Read new code with \`${at} show ${head}:path\`, old code with \`${at} show ${base}:path\`, the diff with \`${at} diff ${base} ${head} -- path\`, and search with \`${at} grep pattern ${head}\`.`;
}
