# Usage

Open **Usage** in a session to compare token counts, estimated costs and prompt caching by provider and model. The local charts cover all sessions on this Pi.

## Compare models

Choose **+ → Usage** in a session or run **Open usage pane** from `Cmd+K` / `Ctrl+K`. Select **7d** or **30d**. Each bar covers one UTC day. An asterisk marks today’s incomplete total. The pane keeps the previous charts visible while it loads a new report. Returning to a window reuses its report for up to one minute unless the ledger changes. **Refresh usage charts** always asks for current data.

Providers use different theme colours. Shades of the same colour distinguish models from one provider by varying OKLCH lightness. Hover over a bar segment to find its model in the legend. Hover over or focus a legend entry to highlight that model in the charts. Expand **Provider / model** for token counts, cache hit rates and estimated costs in US dollars. For account limits and prepaid balances, use **Subscriptions**.

To hide the pane (`~side/ronsanzone.usage.pane`) from session menus, clear **Enable usage pane** in **Your preferences → Usage**. This leaves local collection running.

## Check prompt caching

**Prompt caching** separates cache reads, cache writes and uncached input. The hit rate is the percentage of prompt tokens read from cache. The local report shows **N/A** when cache counts are incomplete or there are no prompt tokens.

The **Prompt-cache re-bill diagnostics** table lists possible cache misses. Usage compares consecutive requests to the same provider and model in a conversation, up to five minutes apart. It flags `Cache re-billed` if the previous prompt had at least 4,096 tokens and the next prompt meets all three thresholds relative to that size:

- Total prompt tokens reach at least 60%.
- Uncached input and cache writes together reach at least 50%.
- Cache reads fall below 25%.

The extra cost estimate assumes a 90% cache discount. Only the provider can confirm the actual charge.

## Who sees what

Signed-in readers can see the aggregate charts. Only Pi owners can see re-bill events across sessions. A report for one session requires **Read** access to that session or Pi ownership.

In a session, **Send to Agent** previews the displayed report’s time window, token and batch totals, estimated cost and cache hit rate when available. It leaves out model routes and re-bill events.

Use the bubble on **Token usage**, **Prompt caching** or **Prompt-cache re-bill diagnostics** to share only that card’s aggregate for the displayed window. No model routes or individual events are sent. The chart actions are unavailable until the current report loads.

## Read a session report in Code Mode

Use `ronsanzone__usage__ledger__read` in the `ronsanzone__usage` namespace for local totals and a breakdown by provider and model. Set `windowDays` to `7` or `30`. Pass `sessionOnly: true` for the calling session’s totals and re-bill events. Agents cannot request another session’s details.

Agents can also open and close the pane with `ronsanzone__usage__pane__open` and `ronsanzone__usage__pane__close`.

## What Pi Roam records

The server keeps 30 days of daily totals in `usage/ledger.sqlite`. It records `input`, `output`, `cache_read`, `cache_write`, `reasoning` and estimated cost in US dollars across sessions, forks, subagents and model tool calls.

```mermaid
---
config:
  flowchart:
    curve: step
---
flowchart LR
  Worker["`**Session worker**
Turns and model tools`"]
  Store["`**LocalUsageStore**
30-day SQLite ledger`"]
  Pane["`**Usage pane**
7 or 30 days`"]
  Worker --> Store
  Store --> Pane
```

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.usage
```
