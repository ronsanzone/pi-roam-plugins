/**
 * Where the map is, as one string of the address: the change, then the part, file or symbol. `-` for the uncommitted
 * work and for no place. Pi's server refuses an address with a slash inside a piece, even encoded, and then nobody can
 * reload the page: slashes and hashes are written `~1` and `~2`.
 */
export const placeOf = (review: string, at: string | undefined) => `${piece(review)}/${piece(at)}`;
const piece = (text: string | undefined) =>
	encodeURIComponent((text || "-").replaceAll("~", "~0").replaceAll("/", "~1").replaceAll("#", "~2"));

export function readPlace(value: string | undefined): { review: string; at: string | undefined } {
	const [review, at] = (value ?? "").split("/").map((bit) => {
		const text = decodeURIComponent(bit).replaceAll("~2", "#").replaceAll("~1", "/").replaceAll("~0", "~");
		return text === "-" ? "" : text;
	});
	return { review: review ?? "", at: at || undefined };
}
