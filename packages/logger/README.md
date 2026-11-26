# @copypaste/logger

Structured logs: one JSON line per event on stdout or stderr, with fields named by OpenTelemetry's
semantic conventions. No vendor SDK: the host ships the lines wherever it likes. A line written
while an OpenTelemetry span is active carries its `trace_id`, `span_id` and `trace_flags`, read
through `@opentelemetry/api`, which does nothing until a host registers a tracing SDK.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { createLogger, failure } from "@copypaste/logger/logger";

const defaults = { level: "info", format: "json", serviceName: "my-service" } as const;
// `settings` is read on every line; a host's config gives it (`@copypaste/config`'s `log`).
const log = createLogger(
  { job_failed: failure("error", "The job failed") },
  settings.log,
  defaults,
);
log("job_failed", { error });
```

Each app declares its events once, in a registry with the fields each may carry. A line never
carries an error's message, which can quote a clip's name or content: a `failure` line has the
event's own message, and the error's `error.type`, `exception.type` and its stack's frames alone.
A `LoggableError` is the exception: the code words its message from names alone (a setting's, a
function's), never from a value, and a line carries it as `exception.message`.

## Exports

| Import                        | Contents                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------- |
| `@copypaste/logger/logger`    | `createLogger` and event helpers such as `failure`                               |
| `@copypaste/logger/settings`  | Rules for the settings: `LogLevel`, `LogFormat`                                  |
| `@copypaste/logger/exception` | A thrown value's OpenTelemetry fields, never its message but a `LoggableError`'s |
| `@copypaste/logger/testing`   | Console spies, and `inSpan` to write a line in a span                            |

## Settings

A level (`debug`, `info`, `warn`, `error`), a format (`json`, or `pretty` for a terminal) and a
service name. This repository's apps read them from `LOG_LEVEL`, `LOG_FORMAT` and
`OTEL_SERVICE_NAME`.

## See also

- [Operations](../../docs/operations.md#logs)
