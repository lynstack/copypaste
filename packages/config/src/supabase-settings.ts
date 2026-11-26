import { noSettings, readSettings, required, TEXT } from "./read-settings.ts";
import type { Source } from "./source.ts";

/**
 * The Supabase project: the `postgrest` database's when it names no API of its own, and live
 * sync's. URL and publishable key at build.
 */
export type SupabaseSources = { url: Source; publishableKey: Source; secretKey: Source };

/** What the app's server reaches a Supabase project with. */
export type SupabaseProject = { url: string; secretKey: string };

/**
 * The project `project` names, its URL read from `url` (as the build wrote it); throws when the
 * host names no project, or its settings are missing.
 */
export function readSupabase(project: SupabaseSources | undefined, url: Source): SupabaseProject {
  const { secretKey } = project ?? noSettings("Supabase");
  return readSettings({ url: required(url, TEXT), secretKey: required(secretKey, TEXT) });
}
