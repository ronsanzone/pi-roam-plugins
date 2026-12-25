import type { ProviderName } from "./contract.ts";
import type { Provider } from "./provider.ts";
import { hark } from "./provider-hark.ts";
import { push } from "./provider-push.ts";
import { texts } from "./provider-texts.ts";

export const PROVIDERS: Readonly<Record<ProviderName | "push", Provider>> = { push, texts, hark };
