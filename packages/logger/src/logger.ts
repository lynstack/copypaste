import { isSpanContextValid, trace } from "@opentelemetry/api";
import { exceptionAttributes, type LogAttributes } from "./exception.ts";
import { type LogLevel, type LogSettings, LOG_LEVELS } from "./settings.ts";

/** How an event is logged: its level, and its message and attributes from what it is given. */
export interface EventSpec<Input> {
  level: LogLevel;
  describe: (input: Input) => { message: string; attributes: LogAttributes };
}

/** What a failure is logged with: the error. */
export interface Failure {
  error: unknown;
}

/**
 * An event about a failure at `level`: the fixed `message`, never the error's own, which can
 * quote a clip's name or content, and the error's `exceptionAttributes`.
 */
export const failure = (level: LogLevel, message: string): EventSpec<Failure> => ({
  level,
  describe: ({ error }) => ({ message, attributes: exceptionAttributes(error) }),
});

/** Every logger's own event: its settings were malformed, so it took the defaults. */
const CONFIG_ERROR = "log_config_error";
const CONFIG_ERROR_SPEC = failure("warn", "A log setting is malformed; the defaults apply");

/** An app's events, by name: each is logged only through its entry. */
export type EventRegistry<Inputs> = { [E in keyof Inputs]: EventSpec<Inputs[E]> };

// Errors and warnings go to stderr, the rest to stdout, as hosts read a line's level from that.
const WRITE: Record<LogLevel, (line: string) => void> = {
  debug: (line) => console.debug(line),
  info: (line) => console.info(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

const severity = (level: LogLevel) => LOG_LEVELS.indexOf(level);

/**
 * A server's one way to log: `log(event, input)` writes one line for an event of `events` to
 * stdout or stderr, as JSON for a log service or, with format `pretty`, for a person, and drops
 * lines below the level. `settings` is read on every line; when it throws, the logger uses
 * `defaults` until it reads well again, and writes `log_config_error` on the first line of each
 * such run.
 */
export function createLogger<Inputs>(
  events: EventRegistry<Inputs>,
  settings: () => LogSettings,
  defaults: LogSettings,
) {
  let settingsErrorReported = false;

  /** `settings`, else `defaults`, reporting the first failure of each run (`log_config_error`). */
  function readSettingsReportingErrors(): LogSettings {
    try {
      const read = settings();
      settingsErrorReported = false;
      return read;
    } catch (error) {
      if (!settingsErrorReported) {
        settingsErrorReported = true;
        write(defaults, CONFIG_ERROR, CONFIG_ERROR_SPEC.describe({ error }), "warn");
      }
      return defaults;
    }
  }

  return function log<E extends keyof Inputs & string>(event: E, input: Inputs[E]): void {
    const spec = events[event];
    write(readSettingsReportingErrors(), event, spec.describe(input), spec.level);
  };
}

type Description = { message: string; attributes: LogAttributes };

function write(settings: LogSettings, event: string, description: Description, level: LogLevel) {
  if (severity(level) < severity(settings.level)) return;
  const line = { timestamp: new Date().toISOString(), level, event, message: description.message };
  WRITE[level](
    settings.format === "json"
      ? jsonLine(line, settings.serviceName, description.attributes)
      : prettyLine(line, description.attributes),
  );
}

interface Line {
  timestamp: string;
  level: LogLevel;
  event: string;
  message: string;
}

/**
 * The active span's trace context, by the fields OpenTelemetry names it with in a log outside
 * OTLP, so a line leads to its trace; none when no tracing SDK runs, or no span is active.
 */
function traceContext(): LogAttributes {
  const span = trace.getActiveSpan()?.spanContext();
  if (span === undefined || !isSpanContextValid(span)) return {};
  return {
    trace_id: span.traceId,
    span_id: span.spanId,
    trace_flags: span.traceFlags.toString(16).padStart(2, "0"),
  };
}

function jsonLine(
  { timestamp, level, event, message }: Line,
  serviceName: string,
  attributes: LogAttributes,
): string {
  return JSON.stringify({
    timestamp,
    level,
    message,
    "event.name": event,
    "service.name": serviceName,
    ...attributes,
    ...traceContext(),
  });
}

function prettyLine({ timestamp, level, event, message }: Line, attributes: LogAttributes) {
  const { "exception.stacktrace": stack, ...rest } = attributes;
  const pairs = Object.entries({ ...rest, ...traceContext() })
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}=${String(value)}`)
    .join("");
  const head = `${timestamp} ${level.toUpperCase().padEnd(5)} ${event}: ${message}${pairs}`;
  return stack === undefined ? head : `${head}\n${String(stack)}`;
}
