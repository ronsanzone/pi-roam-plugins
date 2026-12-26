# Loading status

Use `LoadingStatus` when a pane or a meaningful part of it is waiting for data. It uses the same Pi Roam `WorkingMark` as chat and the session sidebar. The comet is decorative; the text tells people what is loading. Pi Roam supplies the light and dark marks and stops the animation with reduced motion.

```tsx
import { LoadingStatus } from "../../shared/loading-status/loading-status.tsx";

<LoadingStatus label={pending ? t("loadingReport") : undefined} />
<section aria-busy={pending}>{report}</section>
```

Declare `pi.transcript` in the consumer’s `requires` list. Keep the status outside the busy content so assistive technology can announce its text during the wait. Leave the last successful result on screen if it is still useful. Clear the label on success, failure and cancellation. The component does not start, retry or monitor requests. Use Elanor's `Button` with `pending` for progress on an action button instead.

The [Usage page tests](../../plugins/usage/test/usage-view.test.tsx) cover first load, refresh with cached charts, failure and stale responses.
