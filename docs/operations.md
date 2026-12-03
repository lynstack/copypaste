# Operations

## Cleanup

Every clip expires. Any request that finds an expired clip deletes it, and a database job does
the same every five minutes. What remains is deleting stored files, which the cleanup endpoint
does:

```
GET /api/cron/cleanup
Authorization: Bearer <CRON_SECRET>
```

It sits at the site's root, whatever `COPYPASTE_BASE_PATH` is. Schedule it daily:

| Deployment                             | Scheduler                                   |
| -------------------------------------- | ------------------------------------------- |
| [Vercel](deploy/vercel.md)             | Vercel Cron, from the host's `vercel.json`  |
| [Node server](deploy/node-server.md)   | The `cleanup` container, daily at 03:00 UTC |
| [Self-hosting](deploy/self-hosting.md) | The `cleanup` container, every five minutes |

On plain Postgres there is no `pg_cron`, so the self-hosted cleanup runs every five minutes to
delete expired clips too.

The cleanup deletes queued files in batches, up to 1,000 a request (S3's `DeleteObjects`). A file
the store fails to delete stays queued, put off for 1 hour behind the rest, so it never holds up
the queue. Its log line (`cleanup`) counts the files deleted and dropped from the queue
(`cleanup.forgotten_objects`; one another write holds is deleted again next run), those that
failed (`cleanup.failed_objects`) and those still due when it stopped (`cleanup.pending_objects`): a
backlog that grows from one run to the next needs a look. Deleted files are unreachable at once,
because download links expire within minutes.

It also logs a warning (`database_near_limit`) once the database holds 80% of
`DATABASE_SIZE_LIMIT_MB`.

## Logs

The server writes one JSON line per event: `info` and `debug` to stdout, `warn` and `error` to
stderr. Shipping them is the host's job: Vercel log drains, CloudWatch, a Datadog agent, or Fluent
Bit or Vector into Elasticsearch or Loki.

Every line has `timestamp` (ISO 8601), `level`, `message`, `event.name` and `service.name`. Other
fields follow [OpenTelemetry's semantic conventions](https://opentelemetry.io/docs/specs/semconv/)
where one exists (`http.request.method`, `http.route`, `error.type`, …), plus
`request.id`. A line written inside a traced request also has `trace_id`, `span_id` and
`trace_flags`, as OpenTelemetry names them in logs outside OTLP, which lead to its trace
([Traces](#traces)).

| Event                    | Level | When                                                                                                             |
| ------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------- |
| `api_error`              | error | An API route failed unexpectedly.                                                                                |
| `request_failed`         | warn  | An API route responded 500 or more on purpose, e.g. 503 `busy`.                                                  |
| `request_error`          | error | Any other server error the framework caught.                                                                     |
| `announce_error`         | error | A live-sync announcement failed.                                                                                 |
| `burn_link_failed`       | error | A burn-after-read clip's file links couldn't be signed.                                                          |
| `csp_config_error`       | error | A host in the settings is malformed; it is left out of the CSP.                                                  |
| `log_config_error`       | warn  | `LOG_LEVEL` or `LOG_FORMAT` is malformed; defaults apply.                                                        |
| `live_sync_config_error` | warn  | A live-sync setting is malformed; `/api/live-sync` names none. Written by the build, which prerenders the route. |
| `tracing_config_error`   | error | A tracing setting is malformed; the server makes no spans.                                                       |
| `cleanup`                | info  | The cleanup ran, with counts.                                                                                    |
| `database_near_limit`    | warn  | The database passed 80% of its size limit.                                                                       |

The realtime server logs `realtime_server_started` and `realtime_server_error`, and every five
minutes `realtime_stats` (its open connections, channels in use and the largest channel's
members, counts only), with `service.name` `copypaste-realtime-node` by default.

Each app's registry lists its events and the fields each may carry:
`packages/server/src/log-events.ts` and `packages/host/src/log/log-events.ts` for the app,
`apps/realtime-node/src/log-events.ts` for the realtime server.

**Privacy.** A log line names a route by its template (`/api/clip/files/[fileId]`), never its
path, and never carries clip content. A line about a failure never carries the error's message, which can
quote a clip's name or content (a database error, a JSON parse error): its `message` is the event's
own, and it keeps `error.type` (the error's code, else its name), `exception.type` and
`exception.stacktrace` with the stack's frames alone, as spans do ([Traces](#traces)). Only an
error the code words from names alone, never a value (a `LoggableError`), keeps its message, in
`exception.message`: a malformed setting's names the variable to fix (`csp_config_error`,
`log_config_error`, `live_sync_config_error`, `tracing_config_error`: "Missing S3_BUCKET"), and
the `postgres` driver's names a database function it can't call ("No function copypaste.…").
Spans and the page's error reports leave out every message, a `LoggableError`'s too.

`request_error` names what failed in `request.handler` (`page`, `route`, `action` or `proxy`)
and, when React gave the error an ID, carries it in `react.error.digest`, as the page's own
report of that error does.

**Errors logged twice.** A server error Next.js catches is logged as `request_error`, and Next.js
also prints the error on stderr in its own unstructured form, which a log service reads as a line
of its own. Next.js has no setting to turn its print off.

**Request IDs.** Each request gets an ID: the `x-vercel-id` or `x-request-id` header it came
with, or a new UUID. The response returns it in `x-request-id`, so a response seen in the
browser's developer tools leads to its log lines.

## Traces

Set `OTEL_EXPORTER_OTLP_ENDPOINT` ([Configuration](configuration.md#traces)) and the server sends
OpenTelemetry spans over OTLP/HTTP (protobuf) to any collector or vendor that takes OTLP: the
OpenTelemetry Collector, Grafana Tempo, Jaeger, Honeycomb, Datadog, … Unset, it makes none.

Each request is a trace of:

- Next.js's own spans: the request (`GET /copypaste-app/[lang]/clip`, by its route), rendering,
  and each `fetch` the server makes (Supabase's API, the file store);
- one per API request, named by its route's template (`PUT /api/clip`), with
  `http.route` and `http.response.status_code`, an error when it responds 500 or more;
- one per database call, named by its SQL function (`find_and_renew_clip`), a client span with
  `db.system.name` and `db.stored_procedure.name`, and its SQLSTATE as `error.type` when it fails.

The API's spans come under the instrumentation scope `@lynstack/copypaste/server`, the database
calls' under `@lynstack/copypaste/db`, to filter them from a host's own.

**Privacy.** A span never carries a clip name or content. The app's own spans hold no path,
argument, row or error message. Next.js records a request's path (`http.target`, and with
`NEXT_OTEL_VERBOSE` in `next.route`), a fetch's whole URL (`http.url`, in the span's name and in
`next.span_name`, a signed link to the file store among them) and a failed span's error message (its
status, an `exception` event), so every span is sent through `redactSpans`
(`@lynstack/copypaste/host/instrumentation`). It cuts each URL attribute (`http.target`, `http.url`,
`url.full`, `url.path`, `url.query`), on the span and its links, to its origin, or removes it when
it has none, and every place the name repeats a whole URL alike; removes each request header's
(`http.request.header.*`, which hold the clip's name in `x-clip-name` and a link's token in
`x-clip-link`), should an instrumentation
record them; keeps `next.route` only where
`http.route` says the same, the route's template; and drops every error message, keeping an
exception's type and its stack's frames alone. An end-to-end test
(`apps/host-next/e2e/traces.spec.ts`) checks that what a collector receives names no clip, its text
or a signed link.

**Sampling.** Every trace is kept by default. On a busy site keep a share:
`OTEL_TRACES_SAMPLER=parentbased_traceidratio` and `OTEL_TRACES_SAMPLER_ARG=0.1`. A parent-based
sampler follows a `traceparent` the request came with, which a browser can set: behind a proxy
that doesn't strip it, use `traceidratio` so no caller picks what is kept. A caller's
`traceparent` and `tracestate` are kept as the trace's parent, and exported with it.

Spans are sent in batches every five seconds; those of the last few seconds before the server
stops may be lost. Our realtime server makes no spans: its health is its `realtime_stats` line.

## Health check

`GET /api/health`, at the host's root whatever the base path and open with a site password,
responds `200 {"ok": true}` once the server reaches its database and its file store, else `503`
naming what it couldn't reach (logged as `request_failed`). Each call reads one indexed row and
asks the store for one object's size, so call it every 30 seconds or so, not every second. The
self-hosted stack's container checks it. Our realtime server responds to `GET /health`.

## Rate limiting

Rate limiting is the host's job.

- **Vercel**: one Vercel Firewall rule, 1,000 requests a minute per IP to anything under `/api/`.
  An office of devices behind one IP stays well under it. Over the limit, Vercel responds 429
  without running a function, and the editor retries. The rule stops floods, not a slow drain:
  watch usage, and turn on attack mode (`vercel firewall attack-mode`) under attack.
- **Node server and self-hosting**: set it in the reverse proxy (nginx's `limit_req`, Caddy with a
  rate-limit plugin, or a Cloudflare rule), at least as loose as above.

With `NEXT_PUBLIC_REALTIME_DRIVER=copypaste`, put the realtime server behind the same proxy,
limiting the connections each client holds and opens a minute.

## Analytics

Analytics are the host's choice. A generated host adds Vercel Web Analytics and Speed Insights on
Vercel only, and none elsewhere. The home page and `/clip` are reported by their path, without
the hash, which holds a clip's name and key (`/clip#<name>`), and with only two kinds of query
parameter: `lang` naming a language, and the campaign's `utm_*`, whose values reach the tracker
as the link's author wrote them. Any other path, where a clip's name may have been typed, is
reported as `/not-found`, with no query. `reportedUrl` (`@lynstack/copypaste/host/privacy`) makes
a URL what any tracker may see; in a Next.js host,
`useReportedPage` (`@lynstack/copypaste/next/analytics`) gives it the page shown.

## Browser errors

The app sends no error from the browser anywhere itself: a host that tracks them (Sentry,
Datadog, its own endpoint) sets a reporter in its
[`instrumentation-client.ts`](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation-client):

```ts
import { reportUncaughtErrors, setClientErrorReporter } from "@lynstack/copypaste/next/error";

setClientErrorReporter((report) => myTracker.send(report), { basePath: "" });
reportUncaughtErrors(); // leave it out if the tracker hears window errors itself
```

Each error a page's boundary catches (`source`: `page`, `root`, `clip-screen`), live sync set up
wrong on the host (`live-sync`, `error.type` `LiveSyncSetupError`: a realtime server with no
driver, without its settings or with a URL of the wrong form, with no transport listed for it,
or no list rendered at all; the page says live sync isn't set up), and with `reportUncaughtErrors`
each one thrown or rejected on the app's pages (`uncaught`), reaches it as
a `ClientErrorReport`: `error.type` (its code, else its name), `exception.stacktrace` (its frames
alone), `react.error.digest` (which the server's `request_error` line carries) and `url.full`
(`reportedUrl`). **Never the message**, which can quote a clip's text (a JSON parse error does),
and never the page's address: the stack's frames name it by `reportedUrl` too, and the app's
build files without their query. A tracker that
records more of its own (the page's URL, its requests, the console) must be set not to:
see [Analytics](#analytics).

## New versions

Each build carries a deployment ID (`NEXT_DEPLOYMENT_ID`, or Vercel's). While a tab is visible, at
most every 30 minutes, it asks `GET /api/version`. It also asks when an API response is one it
can't make out (a refusal code it doesn't know, or a body past the contract it was built with): at
once, or a minute after the last check such a response asked for. Such a refusal stops the save it
responded to, keeping the text on screen, rather than retrying on a guess. When the response names
another deployment, a bar offers a reload. The page never reloads by itself, so no unsaved text is
lost. A build without a deployment ID never asks.
