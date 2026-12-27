# Usage

Charts tokens, estimated cost and prompt caching by model for the last 7 or 30 days.

Open it with **+ → Usage**, or **Open usage pane** in the command menu. It covers all sessions on this Pi. Each bar is one UTC day; an asterisk marks today.

- **Token usage:** tokens and estimated cost in US dollars by provider and model.
- **Prompt caching:** cache reads, cache writes and uncached input. The hit rate is the share of prompt tokens read from cache.
- **Re-bill diagnostics:** requests that probably missed the cache. Only the provider can confirm the charge.
- **Send to Agent:** sends totals, without models or single requests.

To hide the pane, clear **Enable usage pane** in your settings. Usage is still recorded.

## Re-bill rule

Two requests to the same model in a conversation, at most 5 minutes apart, the first with at least 4,096 prompt tokens. The second is flagged when, relative to the first prompt, it has at least 60% as many tokens, at least 50% uncached or written to cache, and under 25% read from cache. The cost estimate assumes a 90% cache discount.

## Data

The server keeps 30 days of daily totals in `usage/ledger.sqlite`. Signed-in readers see the charts, only owners the re-bill events. Agents read their own session's report with `ronsanzone__usage__ledger__read`.

## Credits

A fork of `usage` 0.1.8 by [Rui Carmo](https://github.com/rcarmo/pi-roam-plugins) (MIT). See `THIRD-PARTY.md`.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.usage
```
