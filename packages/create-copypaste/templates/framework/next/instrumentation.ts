import { createOnRequestError } from "@lynstack/copypaste/next/instrumentation";
import config from "@/copypaste.config";
import { log } from "@/server/logger";

// Next.js builds this file for the Edge runtime too, which loads no tracing SDK.
export const onRequestError = createOnRequestError({ log });

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startConfiguredTracing } = await import("@lynstack/copypaste/host/tracing");
  startConfiguredTracing(config, log);
}
