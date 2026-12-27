# pi-roam-plugins

Ron's plugins for Pi Roam: one per folder in `plugins/`, shared code in `shared/`. His Roam runs the main checkout live, so leave that on `main` and work in a worktree.

Bun isn't on the PATH: write `npx -y bun@$(cat BUN_VERSION)` for `bun`. A new worktree needs `bun install --ignore-scripts` first.

- Optimize for quick rounds. To let Ron try something: commit, fast-forward the main checkout's `main` to it, Apply. That needs no PR, test Pi, version or CI, and a revert undoes it. Use your judgement on what to check; be careful with what a revert can't undo, such as stored data, sign-in or messages sent.
- Release what has settled, together. Don't sit and wait for CI: end your turn.
- Before a release, run `bun run check` (seconds) and `SELECTED_PLUGINS=<slug>,<slug> bun run test:plugins` for what you changed. CI runs them again. `bun test` skips every plugin.
- `check` knows the rules for manifests, icons, READMEs and packages, and says what to fix. `format`, `sync:catalog` and `sync:icons` do much of it for you.
- A change people will notice needs a new version in `plugin.json` and `package.json`, and a `CHANGELOG.md` entry in the user's words, which Roam shows them.

## Reusable components

Use Roam's and Elanor's own controls first (`SearchField`, `PickRow`, `TitleRow`, `ConfirmPopover`, `ConfirmSheet`, `Button`, `Field`), then [`shared/`](shared/README.md), then your own; never another plugin's modules. Labels are in sentence case. How a plugin looks and behaves follows the rules at the head of [DESIGN.md](DESIGN.md), icons its icon section. Look at a changed screen narrow and wide, in light and dark.
