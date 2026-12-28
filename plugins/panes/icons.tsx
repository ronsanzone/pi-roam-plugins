// Pi's own icon set (Material Symbols), those of it that Pi's API doesn't hand on.
const Icon = ({ d }: { readonly d: string }) => (
	<svg aria-hidden="true" fill="currentColor" fillRule="evenodd" height="1em" viewBox="0 -960 960 960" width="1em">
		<path d={d} />
	</svg>
);

// An even split has no icon there: Pi's dock icon with the line in the middle, so frame, corners and stroke are its
// neighbours'.
const FRAME =
	"M211-144q-27.64 0-47.32-19.68T144-211v-538q0-27.64 19.68-47.32T211-816h538q27.64 0 47.32 19.68T816-749v538q0 27.64-19.68 47.32T749-144H211Z";
export const SplitRightIcon = () => <Icon d={`${FRAME}M216-216h228v-528H216ZM516-216h228v-528H516Z`} />;
export const SplitDownIcon = () => <Icon d={`${FRAME}M216-516h528v-228H216ZM216-216h528v-228H216Z`} />;

/** close_fullscreen, the counterpart of Pi's open_in_full. */
export const CloseFullscreenIcon = () => (
	<Icon d="m147-96-51-51 261-261H192v-72h288v288h-72v-165L147-96Zm333-384v-288h72v165l261-261 51 51-261 261h165v72H480Z" />
);
