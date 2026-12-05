import { createBlobObjectStore } from "./blob-material-store.mjs";
import { createPostgresObjectStore } from "./postgres-object-store.mjs";

// Exactly one writer of record. A database error must never redirect a write
// to an old store and leave two different histories behind.
export function createPersonalObjectStore(options = {}) {
  const env = options.env ?? process.env;
  return env.FLY_VIEW_DATABASE_URL ? createPostgresObjectStore({...options, env}) : createBlobObjectStore({...options, env});
}
