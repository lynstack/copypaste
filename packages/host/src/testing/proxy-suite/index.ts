import { describe } from "vitest";
import { describeBasePath } from "./base-path";
import { describeClientUnlock } from "./client-unlock";
import type { ProxyUnderTest } from "./harness";
import { describeLockedSite } from "./locked-site";
import { describeOpenSite } from "./open-site";

export type { ProxyUnderTest };

/**
 * What every framework's adapter of the app's proxy (`decideProxy`) must do, run on `adapter`: the
 * site lock, the security headers, the request's ID and whose each path is, as a visitor's request
 * meets them.
 */
export function describeProxy(adapter: ProxyUnderTest): void {
  describe(`the app's proxy on ${adapter.name}`, () => {
    describeOpenSite(adapter);
    describeLockedSite(adapter);
    describeClientUnlock(adapter);
    describeBasePath(adapter);
  });
}
