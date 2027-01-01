// Imported first: the engine decides where it keeps things as it loads, and a test's do not belong with a person's.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.GNEISS_CACHE = mkdtempSync(join(tmpdir(), "gneiss-cache-"));
