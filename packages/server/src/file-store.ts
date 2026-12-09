import type { StorageDriver } from "@copypaste/storage/driver";
import { refused } from "./http.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * The site's file store, for a route that uploads to it or downloads from it; throws the refusal
 * `filesOff` on a host that runs without one.
 */
export function requireFileStore(deps: Pick<ServerDeps, "storage">): StorageDriver {
  const store = deps.storage();
  if (store === null) throw refused("filesOff");
  return store;
}
