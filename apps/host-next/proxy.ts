import { createProxy } from "@lynstack/copypaste/next/proxy";
import { configuredShell } from "@/server/configured-shell";

export const proxy = createProxy(configuredShell);
