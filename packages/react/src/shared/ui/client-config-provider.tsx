"use client";

import type { ReactNode } from "react";
import { setClientConfig, type ClientConfig } from "#/shared/config";

/**
 * Gives the page its host's config before anything below it renders, on the server and in the
 * browser alike: the API's client and live sync are modules, not components, so it is set where
 * they read it.
 */
export function ClientConfigProvider({
  config,
  children,
}: {
  config: ClientConfig;
  children: ReactNode;
}) {
  setClientConfig(config);
  return children;
}
