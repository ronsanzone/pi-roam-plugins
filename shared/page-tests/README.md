# Component test helpers

For the plugins' `test/*.test.tsx`, which run in a page of a real browser on a real server (`componentPage` of `@earendil-works/pi-roam/v1/testing/component`).

- [`answering(page, Contract, answers)`](answers.ts) answers the methods named, for what a test can't have: a provider's service, a desktop app, an agent's run. Everything else stays the server's, rights included. Call it before `render`. To delay or refuse a call of the real server, use the page's own `page.calls` instead.
- [`setPreference(page, preference, value)`](preferences.ts) sets a preference of the page's person, before `render` or live.
- [`neighbour/`](neighbour/server.ts) lets the tested plugin's server import `shared/`. A component test loads its plugin by the folder alone, which may import nothing outside it. Usage and Subscriptions need it: their test files say `// roam-test: plugins shared` in their head, which [`shared/package.json`](../package.json) makes possible.
- [`usage-exporter/`](usage-exporter/server.ts) stands for a plugin that ships usage elsewhere, in Usage's tests.

A helper that works on the server goes in a file named `<name>.node.ts`: the page calls its functions in the test's process, where `caseServer()` is the case's server.
