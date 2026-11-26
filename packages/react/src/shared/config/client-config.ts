import type { ClientConfig } from "@copypaste/client/client-config";

export type { ClientConfig };

let current: ClientConfig | null = null;

/** Sets what `clientConfig` answers: the host's, given once before the page uses it. */
export function setClientConfig(config: ClientConfig): void {
  current = config;
}

/** The host's config; throws when none was given (`ClientConfigProvider`). */
export function clientConfig(): ClientConfig {
  if (!current) throw new Error("No client config: render the page inside a ClientConfigProvider");
  return current;
}

/** `path` (from `/api/…`) under the path the app is mounted under. */
export const apiPath = (path: string) => `${clientConfig().basePath}${path}`;

/**
 * The app's home page under `basePath`, which every path of the app is below: the path its
 * cookies are scoped to, so a host's own pages don't receive them.
 */
export const siteRoot = (basePath: string) => basePath || "/";

/** One of the app's pages (`/` its home, `/clip` a clip's) under the path it is mounted under. */
export function pagePath(path: string): string {
  const { basePath } = clientConfig();
  return path === "/" ? siteRoot(basePath) : `${basePath}${path}`;
}
