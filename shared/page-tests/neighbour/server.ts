// A component test loads the plugin it is in by its folder alone, and a plugin may import only from the repositories
// beside it. This empty plugin makes `shared/` one, where a test's head says `// roam-test: plugins shared`.
// roam-test: keeps no state
import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {});
