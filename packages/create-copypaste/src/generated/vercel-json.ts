import { CLEANUP_PATH } from "@copypaste/core/paths";
import { jsonFile } from "./json-file.ts";

/** When Vercel Cron runs the cleanup: daily at 03:00 UTC, as compose.yml's container does. */
export const CLEANUP_SCHEDULE = "0 3 * * *";

/**
 * vercel.json: Vercel Cron calls the cleanup once a day. No region: a project takes Vercel's
 * default, or the one set in its settings.
 */
export function vercelJson(): string {
  const config = {
    $schema: "https://openapi.vercel.sh/vercel.json",
    crons: [{ path: CLEANUP_PATH, schedule: CLEANUP_SCHEDULE }],
  };
  return jsonFile(config);
}
