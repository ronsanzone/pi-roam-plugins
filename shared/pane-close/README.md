# Pane close matching

`closableSidePaneIds` in [`pane-close.ts`](pane-close.ts) selects side-tab IDs from one area's `useSessionTabs().views`, including background tabs. It matches the exact `side:<part>` ID and slash-delimited descendants, in view order, and skips tabs marked non-closable.

## Adoption

1. Pass the current area's `tabs.views` and the side-part token's `part`. Omit the predicate to select every closable tab for the part, including the bare ID.
2. For a targeted request, pass a predicate that parses the decoded segments with the plugin's route shape and checks the target. The helper excludes the bare ID, splits before decoding and skips undecodable routes. The predicate rejects invalid plugin routes.
3. Call `tabs.close(ids)` only when the result is non-empty. Keep access checks, subscriptions and event ID and timestamp deduplication in the plugin. Each area receiving an event must match its own views independently.

## Consumers

Usage and Subscriptions use untargeted close events.

## Check the receiving area

A background tab can have a name reporter without a mounted body. For side parts, subscribe from `tabName` when the close request must reach those tabs. Keep manual keyboard commands in the active area. Use the [reporter fixture](test/close-request.tsx) with two areas, another session, a similar part name and a non-closable tab.
