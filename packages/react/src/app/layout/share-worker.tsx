"use client";

import { useEffect } from "react";
import { registerShareWorker } from "#/shared/share-target";

/**
 * Registers the share worker on every page (`registerShareWorker`): the installed app may be
 * shared to before its home page is opened. Draws nothing.
 */
export function ShareWorker() {
  useEffect(() => {
    void registerShareWorker();
  }, []);
  return null;
}
