import * as v from "valibot";

/** Most to least detailed: a level shows its own lines and every level after it. */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
/** `json` is one line per entry, for log services; `pretty` is for a person at a terminal. */
export const LOG_FORMATS = ["json", "pretty"] as const;

// The rules of the log's settings, each message naming no setting: the config puts its name first.

/** The least severe level logged. */
export const LogLevel = v.pipe(
  v.string(),
  v.picklist(LOG_LEVELS, `must be one of ${LOG_LEVELS.join(", ")}`),
);
export type LogLevel = (typeof LOG_LEVELS)[number];

/** How a line is written. */
export const LogFormat = v.pipe(
  v.string(),
  v.picklist(LOG_FORMATS, `must be one of ${LOG_FORMATS.join(", ")}`),
);
export type LogFormat = (typeof LOG_FORMATS)[number];

export interface LogSettings {
  level: LogLevel;
  format: LogFormat;
  /** OpenTelemetry's `service.name`: which deployment a line came from, in a shared log store. */
  serviceName: string;
}
