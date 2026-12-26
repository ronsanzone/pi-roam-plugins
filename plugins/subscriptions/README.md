# Subscriptions

The Coding sidebar and **Subscriptions** session pane show Pi owners the allowances, reset times and prepaid balances reported by their providers.

## Check whether an allowance will last

Choose **+ → Subscriptions** in a session or run **Open subscriptions pane** from `Cmd+K` / `Ctrl+K`. Compare the percentage of the allowance used with the percentage of time elapsed in each window. The coloured gap shows how far ahead of or behind a steady pace you are.

For example, an account that has used 64% of its five-hour window when 40% of the time has passed is **ahead of pace**. One at 27% halfway through the week is **behind pace**.

**Forecast** estimates when you will reach the limit at the average rate since the window began. **Not before reset** means the allowance should last at that rate. Prepaid accounts show available credit and, where the provider reports it, spending this month. For local token counts and cost estimates, use **Usage**.

In the session pane, **Send to Agent** previews the active provider’s quota percentages. It does not include other accounts, account names, credit balances or billing details.

## Check the active account in the sidebar

Open the ring beside **Inbox** to see how much of the current allowance remains. The ring stays visible when you collapse the sidebar or hide its account list.

The sidebar puts the active account first and expands its meter. It follows the selected model in the conversation, focused subagent tab or New Session composer. If the active provider has no meter, the ring shows no quota. Open it to see other accounts.

Choose **Show in sidebar** or **Hide in sidebar** in the footer, or change **Show subscriptions in the sidebar** in **Your preferences → Subscriptions**. The list starts hidden. Both the list and the ring disappear when there are no supported accounts.

## Supported accounts

Pi Roam finds configured model providers (`ModelProvider` things) in Global and other workspaces. It uses their `ProviderMark` icons to identify accounts.

- GitHub Copilot and OpenCode Go report subscription limits. Anthropic and xAI require a subscription OAuth sign-in.
- Radius, OpenRouter, DeepSeek, Moonshot AI and Moonshot AI CN report balances. Radius supports both the Global account and custom HTTPS gateways.
- For **OpenAI** with **Sign in with ChatGPT**, select [ChatGPT usage](https://chatgpt.com/settings/usage). This opens the account signed in to ChatGPT in your browser, which may differ from the one in Pi Roam. This sign-in does not grant access to the Codex usage endpoint.
- **OpenAI Codex** shows its own usage windows in Pi Roam. Subscriptions skips OpenAI and OpenAI Codex accounts that use API keys, including keys that override stored sign-ins.

## Refresh readings and check access

The server queries providers and caches the results. Choose **Refresh subscriptions** to request an update. If a check fails, **Stale** marks the last successful reading and **Unavailable** means there is no reading to show.

API keys and OAuth tokens stay on the server. In Code Mode, `ronsanzone__subscriptions__status` returns details only for providers the session has permission to **Use**. Agents can open or close the session pane with `ronsanzone__subscriptions__pane__open` and `ronsanzone__subscriptions__pane__close`.

```mermaid
---
config:
  flowchart:
    curve: step
    rankSpacing: 34
    nodeSpacing: 28
---
flowchart LR
  APIs["`**Provider APIs**
Usage and credits`"]
  Service["`**Pi Roam server**
Poll and cache usage`"]
  APIs <--> Service
  subgraph Client["Browser"]
    Tracker["`**Active model**
Select provider`"]
    Footer["`**Footer gauge**
Allowance or credit`"]
    Rail["`**Sidebar**
Account meters`"]
    Pane["`**Session pane**
Usage details`"]
    Tracker --> Footer & Rail & Pane
  end
  Service -->|"Owner only"| Tracker
```

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.subscriptions
```
