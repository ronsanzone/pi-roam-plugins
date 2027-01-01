<picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/brand.svg" /><img src="assets/icons/light/brand.svg" width="72" height="72" alt="" /></picture>

# Plugins for Pi Roam

13 plugins for [Pi Roam](https://pi.dev/roam). All are off until you turn them on. [Site](https://ronsanzone.github.io/pi-roam-plugins/)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/projects-wide-dark.webp" />
  <img src="assets/screenshots/projects-wide-light.webp" alt="Project coordinator: the coordinator's chat, and beside it the Overview" />
</picture>

## Install

Needs Pi Roam 1.12.0 or newer. With Pi running, on the same computer:

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
```

Turn plugins on under **Settings → This Pi → Plugins → Yours**, or:

```sh
pi-roam plugin on ronsanzone.projects ronsanzone.themes
```

Or in `pi.json`:

```json
{
  "plugins": {
    "sources": ["git:github.com/ronsanzone/pi-roam-plugins"],
    "on": ["ronsanzone.projects", "ronsanzone.themes"]
  }
}
```

## Plugins

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | Plugin |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/projects.svg" /><img src="assets/icons/light/projects.svg" width="44" height="44" alt="" /></picture> | **[Project coordinator](plugins/projects/README.md)**<br />A session that starts worker sessions for a project's goals and is woken when one finishes, fails or stops. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/gneiss.svg" /><img src="assets/icons/light/gneiss.svg" width="44" height="44" alt="" /></picture> | **[Gneiss](plugins/gneiss/README.md)**<br />Shows a large code change as a map: its layers, the flows through it, and the code behind each part.<br /><sub>Needs Node 22 or newer and git on the session's machine. Pull requests also need the GitHub command gh, signed in.</sub> |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/outlet.svg" /><img src="assets/icons/light/outlet.svg" width="44" height="44" alt="" /></picture> | **[Outlet](plugins/outlet/README.md)**<br />Lets programs on this machine pair with this Pi and use its models and agents. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/wake.svg" /><img src="assets/icons/light/wake.svg" width="44" height="44" alt="" /></picture> | **[Automations](plugins/wake/README.md)**<br />Runs prompts, shell commands or code on a schedule and lists past runs. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/reach.svg" /><img src="assets/icons/light/reach.svg" width="44" height="44" alt="" /></picture> | **[Reach](plugins/reach/README.md)**<br />Sends messages from agents to your phone by notification, iMessage or Hark.<br /><sub>Needs a device that allows notifications. iMessage needs a Mac and a separate Apple Account.</sub> |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/bots.svg" /><img src="assets/icons/light/bots.svg" width="44" height="44" alt="" /></picture> | **[Bots](plugins/bots/README.md)**<br />Shows a project in the sidebar as a figure with its status and the latest line it wrote. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/usage.svg" /><img src="assets/icons/light/usage.svg" width="44" height="44" alt="" /></picture> | **[Usage](plugins/usage/README.md)**<br />Charts tokens, estimated cost and prompt caching by model for the last 7 or 30 days. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/subscriptions.svg" /><img src="assets/icons/light/subscriptions.svg" width="44" height="44" alt="" /></picture> | **[Subscriptions](plugins/subscriptions/README.md)**<br />Shows used quota, reset times and prepaid credit for each AI provider.<br /><sub>Needs an account with a supported provider, such as OpenAI Codex, Anthropic or OpenRouter.</sub> |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/panes.svg" /><img src="assets/icons/light/panes.svg" width="44" height="44" alt="" /></picture> | **[Panes](plugins/panes/README.md)**<br />Adds icons to split and zoom a pane at the end of its tabs, and a zoom that covers the sidebar too. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/themes.svg" /><img src="assets/icons/light/themes.svg" width="44" height="44" alt="" /></picture> | **[Roam Themes](plugins/themes/README.md)**<br />Color themes Yuki-akari, Yama-budo and Waffle Cat, layout styles and a theme editor. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/apple.svg" /><img src="assets/icons/light/apple.svg" width="44" height="44" alt="" /></picture> | **[Apple](plugins/apple/README.md)**<br />Shows this Mac's Reminders in a project and lets its agents add, change and tick them off.<br /><sub>Needs Pi running on a Mac that has your reminders, and Apple's command line tools.</sub> |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/tldraw.svg" /><img src="assets/icons/light/tldraw.svg" width="44" height="44" alt="" /></picture> | **[tldraw boards](plugins/tldraw/README.md)**<br />Opens .tldraw files beside a session. Agents can read and edit them.<br /><sub>Needs a Mac with the tldraw desktop app, and Tailscale.</sub> |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/duo.svg" /><img src="assets/icons/light/duo.svg" width="44" height="44" alt="" /></picture> | **[Duo](plugins/duo/README.md)**<br />Fits Pi to the iPhone Duo's screen, closed and open.<br /><sub>Needs an iPhone Duo. The buttons beside the clock need iOS 27.3 and Pi on the home screen.</sub> |
| <picture><source media="(prefers-color-scheme: dark)" srcset="assets/icons/dark/homescreen.svg" /><img src="assets/icons/light/homescreen.svg" width="44" height="44" alt="" /></picture> | **[Home screen sign-in](plugins/homescreen/README.md)**<br />Adds a field for a sign-in link to Pi's signed-out page.<br /><sub>Needs an iPhone or iPad.</sub> |

## Development

Needs [Bun](https://bun.sh) and Node, in the versions in `BUN_VERSION` and `NODE_VERSION`.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check && bun run test
bun run build:site
```

See [AGENTS.md](AGENTS.md) and [DESIGN.md](DESIGN.md).

## License

[MIT](LICENSE). Not affiliated with Earendil.

- Icon style, scripts and first site: [rcarmo/pi-roam-plugins](https://github.com/rcarmo/pi-roam-plugins) by Rui Carmo (MIT), last compared at [`9505f1a`](https://github.com/rcarmo/pi-roam-plugins/commit/9505f1a).
- Usage and Subscriptions: forks of his 0.1.8 and 0.1.12 at [`8078a3c`](https://github.com/rcarmo/pi-roam-plugins/commit/8078a3ce1d4fea43a8541afe58ec3d89e734c6b8).
- Waffle Cat palette: [OldJobobo/waffle-cat](https://github.com/OldJobobo/waffle-cat) by John Stuart Brown (MIT).
- Push code in Reach: [Pi Pocket](https://github.com/TannerMidd/pi-pocket) by Tanner Middleton (MIT).
