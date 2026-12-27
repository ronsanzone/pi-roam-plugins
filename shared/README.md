# Reusable components

Source shared by the plugins of this catalog lives here and ships with it: a plugin imports it from `shared/` without another plugin being on.

| Component | Entry point | Facet | Consumers |
|---|---|---|---|
| [DOM change filter](dom-observer/README.md) | `dom-observer/changes.ts` | web | Subscriptions, rail slots |
| [Loading status](loading-status/README.md) | `loading-status/loading-status.tsx` | web | Usage, Subscriptions |
| [Pane close matching](pane-close/README.md) | `pane-close/pane-close.ts` | web | Usage, Subscriptions |
| [Rail slots](rail-slot/README.md) | `rail-slot/rail-slot.ts` | web | Subscriptions |
| [Send to Agent](send-to-agent/README.md) | `send-to-agent/send-to-agent.tsx`, `send-to-agent/messages.ts` | web | Usage, Subscriptions |

These come from [rcarmo/pi-roam-plugins](https://github.com/rcarmo/pi-roam-plugins) (Rui Carmo, MIT), cut down to what is used here.

For tests alone:

| Component | Entry point | Consumers |
|---|---|---|
| [Component test helpers](page-tests/README.md) | `page-tests/answers.ts`, `page-tests/preferences.ts` | Projects, Subscriptions, Themes, tldraw, Usage |

When two plugins need the same behaviour, extract the smallest common part, move both over together and list it here with its entry point, the facet it is for and its consumers. The rules are under [Reusable components](../AGENTS.md#reusable-components).
