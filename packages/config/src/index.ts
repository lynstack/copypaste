// @copypaste/config/define: what a host's config file defines its config with, where each setting
// comes from and how it is read. Free of any driver and of `server-only`, so a bundler's config
// (next.config.ts) and a browser page may load it.
export { BUILD_VARIABLE, PUBLIC_BUILD_VARIABLE, type BuildDefines } from "./at-build.ts";
export {
  DEFAULT_LOG_SETTINGS,
  defineCopypasteConfig,
  type CopypasteConfig,
  type CopypasteSources,
} from "./copypaste-config.ts";
export { DB_DRIVERS, type DbDriverName, type DbSettings } from "./db-settings.ts";
export type { LimitSources } from "./limit-settings.ts";
export type { RealtimeSettings } from "./live-sync-settings.ts";
export {
  DEFAULT_REALTIME_LOG_SETTINGS,
  defineRealtimeConfig,
  type RealtimeConfig,
  type RealtimeSources,
} from "./realtime-config.ts";
export {
  optional,
  readSettings,
  required,
  TEXT,
  type Rule,
  type Setting,
} from "./read-settings.ts";
export {
  NO_FILE_STORE,
  STORAGE_CHOICES,
  STORAGE_DRIVERS,
  type StorageDriverName,
  type StorageSettings,
} from "./storage-settings.ts";
export { env, firstSet, fixed, type Reading, type Source } from "./source.ts";
export {
  TRACE_SAMPLERS,
  type TraceSamplerName,
  type TracingSettings,
  type TracingSources,
} from "./tracing-settings.ts";
