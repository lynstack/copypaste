import { LogFormat, LogLevel, type LogSettings } from "@copypaste/logger/settings";
import { optional, readSettings, TEXT } from "./read-settings.ts";
import type { Source } from "./source.ts";

/** Where the log's settings come from: each unset takes its default. */
export type LogSources = { level: Source; format: Source; serviceName: Source };

/** The log's settings with none set, or one malformed: `info`, as JSON, as `serviceName`. */
export const logDefaults = (serviceName: string): LogSettings => ({
  level: "info",
  format: "json",
  serviceName,
});

/** The log's settings, each unset taking `logDefaults`'; throws for a malformed one. */
export function readLog(sources: LogSources, serviceName: string): LogSettings {
  const values = readSettings({
    level: optional(sources.level, LogLevel),
    format: optional(sources.format, LogFormat),
    serviceName: optional(sources.serviceName, TEXT),
  });
  const defaults = logDefaults(serviceName);
  return {
    level: values.level ?? defaults.level,
    format: values.format ?? defaults.format,
    serviceName: values.serviceName ?? defaults.serviceName,
  };
}
