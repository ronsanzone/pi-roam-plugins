# Subscriptions

Shows used quota, reset times and prepaid credit for each AI provider.

Needs: an account with a supported provider.

| Provider | Shows |
|---|---|
| OpenAI Codex, GitHub Copilot, OpenCode Go | Quota |
| Anthropic, xAI | Quota, with a subscription sign-in |
| Radius, OpenRouter, DeepSeek, Moonshot AI | Balance |
| OpenAI with ChatGPT sign-in | A link to ChatGPT's usage page |

API key accounts of OpenAI and OpenAI Codex are skipped.

## Use

- **Pane:** **+ → Subscriptions**, or **Open subscriptions pane** in the command menu. It compares quota used with time elapsed. **Forecast** estimates when the limit is reached at the average rate so far.
- **Ring beside Inbox:** what is left for the model in use.
- **Sidebar list:** off at first. Turn it on with **Show in sidebar**.
- **Send to Agent:** sends the active provider's percentages, without account names, balances or billing details.

**Stale** marks the last reading after a failed check. **Unavailable** means there is none.

Only the Pi's owner sees the readings. Keys and tokens stay on the server. Agents read `ronsanzone__subscriptions__status` for providers they may use.

## Credits

A fork of `subscriptions` 0.1.12 by [Rui Carmo](https://github.com/rcarmo/pi-roam-plugins) (MIT). Licenses are in `THIRD-PARTY.md` and `KINTSUGI-LICENSE.txt`.

## Installation

```sh
pi-roam plugin install git:github.com/ronsanzone/pi-roam-plugins --yes
pi-roam plugin on ronsanzone.subscriptions
```
