# <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/brand.svg" /><img src="assets/icons/light/brand.svg" width="36" height="36" align="top" alt="" /></picture> pi-roam-plugins

Ron Sanzone's plugins for **Pi Roam** (`@earendil-works/pi-roam`). Every plugin ships with `"default": "off"`: add this repository once, then switch on the ones you want under **Settings → This Pi → Plugins → Yours**.

Browse the catalogue at **[ronsanzone.github.io/pi-roam-plugins](https://ronsanzone.github.io/pi-roam-plugins/)**.

## Install

From the **Plugins** view in Pi Roam (**Add plugin**), enter `git:github.com/ronsanzone/pi-roam-plugins`, or install from the CLI:

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.projects ronsanzone.tldraw
```

For declarative configuration in `pi.json`:

```json
{
  "plugins": {
    "sources": ["git:github.com/ronsanzone/pi-roam-plugins"],
    "on": ["ronsanzone.projects", "ronsanzone.tldraw"]
  }
}
```

## Available Plugins

| Icon | Plugin | ID | Version | Description |
|---|---|---|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/projects.svg" /><img src="assets/icons/light/projects.svg" width="32" height="32" alt="Project coordinator" /></picture> | [`projects`](plugins/projects/) | `ronsanzone.projects` | `0.5.0` | A long-lived coordinator session for a project: it starts worker sessions, and the server wakes it when one finishes, fails or is stopped. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/tldraw.svg" /><img src="assets/icons/light/tldraw.svg" width="32" height="32" alt="tldraw boards" /></picture> | [`tldraw`](plugins/tldraw/) | `ronsanzone.tldraw` | `0.1.0` | Live tldraw office boards in Pi: open a .tldraw file in a pane beside a session, and let the session's agents read, draw on and screenshot it through the tldraw office desktop app on this Mac. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/themes.svg" /><img src="assets/icons/light/themes.svg" width="32" height="32" alt="Roam Themes" /></picture> | [`themes`](plugins/themes/) | `ronsanzone.themes` | `0.3.0` | Themes and looks for Pi: a color theme for light and one for dark, tried on live and readable everywhere, and a look that reshapes Pi whatever the theme. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/duo.svg" /><img src="assets/icons/light/duo.svg" width="32" height="32" alt="Duo" /></picture> | [`duo`](plugins/duo/) | `ronsanzone.duo` | `0.3.0` | Fits Pi to an iPhone Duo: the chat's buttons beside the clock, two columns that meet at the fold, and your place kept as you open and close it. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/homescreen.svg" /><img src="assets/icons/light/homescreen.svg" width="32" height="32" alt="Home screen sign-in" /></picture> | [`homescreen`](plugins/homescreen/) | `ronsanzone.homescreen` | `0.1.0` | A box on the signed-out page to paste a sign-in link into, for home screen apps, which have no address bar. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/wake.svg" /><img src="assets/icons/light/wake.svg" width="32" height="32" alt="Wake" /></picture> | [`wake`](plugins/wake/) | `ronsanzone.wake` | `0.1.0` | Routines for a session: its agent is woken with an instruction at the times you ask for, once or again and again, also after a restart. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/bots.svg" /><img src="assets/icons/light/bots.svg" width="32" height="32" alt="Bots" /></picture> | [`bots`](plugins/bots/) | `ronsanzone.bots` | `0.3.0` | A project becomes a bot in the sidebar: a face with a mood, a bubble that says what it is doing, and its chats folded behind it. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/reach.svg" /><img src="assets/icons/light/reach.svg" width="32" height="32" alt="Reach" /></picture> | [`reach`](plugins/reach/) | `ronsanzone.reach` | `0.4.0` | Your agents reach you, and you can answer: notifications, iMessage, and Hark on the lock screen, with quiet hours. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/usage.svg" /><img src="assets/icons/light/usage.svg" width="32" height="32" alt="Usage" /></picture> | [`usage`](plugins/usage/) | `ronsanzone.usage` | `0.1.0` | Local 30-day token and cost ledger, prompt-cache re-bill diagnostics, and Usage charts pane for Pi Roam. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/subscriptions.svg" /><img src="assets/icons/light/subscriptions.svg" width="32" height="32" alt="Subscriptions" /></picture> | [`subscriptions`](plugins/subscriptions/) | `ronsanzone.subscriptions` | `0.1.0` | Provider subscription window, pacing, and prepaid credit meters for Pi Roam with a sidebar dock, footer gauge, and session split pane. |

## Development

Needs [Bun](https://bun.sh) (`BUN_VERSION`) and Node (`NODE_VERSION`).

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check && bun run test
bun run build:site
```

Visual and icon conventions are in [`DESIGN.md`](DESIGN.md), the rules for plugins in [`AGENTS.md`](AGENTS.md).

## Credits

The catalog site, its scripts, workflows and the Pi Mosaic & Wire design system are adapted from [rcarmo/pi-roam-plugins](https://github.com/rcarmo/pi-roam-plugins) by Rui Carmo, under the MIT License.

There is no shared Git history. The first copy matches upstream `0dd6989` (25 December 2026); this repository is level with upstream [`9505f1a`](https://github.com/rcarmo/pi-roam-plugins/commit/9505f1a) (26 December 2026). For the next update, read [what changed since](https://github.com/rcarmo/pi-roam-plugins/compare/9505f1a...main), take what is useful here, and move this line on. Upstream's own plugins and their shared parts, its component gallery, its screenshots and its visitor analytics are left out on purpose, except `usage` and `subscriptions` and the shared parts they need: those are forks of `rcarmo.usage` 0.1.8 and `rcarmo.subscriptions` 0.1.12 at [`8078a3c`](https://github.com/rcarmo/pi-roam-plugins/commit/8078a3ce1d4fea43a8541afe58ec3d89e734c6b8), kept up to date here by hand.
