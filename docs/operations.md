# Operations

This page is for whoever runs a CopyPaste site. It says what to schedule, what the server logs
and traces, what to watch, and what each deployment has to provide itself: analytics and error
tracking. [Limits and abuse](limits.md) has the rate limit and everything else that bounds a site.

## Cleanup

Every clip expires. Any request that finds an expired clip deletes it, and where pg_cron was set
up before the first migration ([Migrations](database.md#migrations)), a database job does the
same every five minutes. What remains is deleting stored files, which the cleanup endpoint does:

```
GET /api/cron/cleanup
Authorization: Bearer <CRON_SECRET>
```

It sits at the site's root, whatever `COPYPASTE_BASE_PATH` is. Schedule it at least daily:

| Deployment                             | Scheduler                                   |
| -------------------------------------- | ------------------------------------------- |
| [Vercel](deploy/vercel.md)             | Vercel Cron, from the host's `vercel.json`  |
| [Node server](deploy/node-server.md)   | The `cleanup` container, daily at 03:00 UTC |
| [Self-hosting](deploy/self-hosting.md) | The `cleanup` container, every five minutes |

Each run also deletes expired clips, up to 5,000 (`reclaim_expired`, the database job's own
call), on every host, and sums what the site's files take once more, correcting the count kept as
they change if a write bypassed it, as a restore without triggers would. Where the database runs no `pg_cron` job (plain Postgres, unless `pg_cron`
was set up before its first migration, [Migrations](database.md#migrations)), the cleanup is all
that deletes them: the self-hosted cleanup runs every five minutes for that. A Vercel or Node
server host on such a database keeps an expired clip's row until its daily cleanup, a day or
longer when more than 5,000 expire between two runs. No request reads the row meanwhile.

How a run works:

- It deletes queued files in batches, up to 1,000 a request to the store (S3's `DeleteObjects`),
  until the queue is empty or it has run for about 45 seconds.
- A file the store fails to delete stays queued, put off for 1 hour behind the rest, so it never
  holds up the queue.
- Deleted files are unreachable at once, because download links expire within minutes.
- A site [without files](file-storage.md#a-site-without-files) deletes no object.

Each run writes one log line, `cleanup`, with its counts:

| Field                        | Counts                                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `cleanup.expired_clips`      | The expired clips deleted, up to 5,000 a run.                                                                                 |
| `cleanup.forgotten_objects`  | The files deleted and dropped from the queue. One that another write holds is deleted again next run, and isn't counted here. |
| `cleanup.failed_objects`     | The files the store failed to delete this run.                                                                                |
| `cleanup.pending_objects`    | The files still due when the run stopped: the backlog.                                                                        |
| `cleanup.duration_ms`        | How long the run took, in milliseconds.                                                                                       |
| `cleanup.database_bytes`     | The database's size on disk.                                                                                                  |
| `cleanup.file_storage_bytes` | What the site's files take in the store, as [`FILE_STORAGE_LIMIT_MB`](limits.md#the-files) counts them.                       |

What to watch:

| Sign                                                     | What to do                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No `cleanup` line at the time scheduled                  | Check the scheduler, and that it sends `CRON_SECRET` as the endpoint above shows. Unset or wrong, the call is refused.                                                                                                                                                                                                                                                                       |
| `cleanup.pending_objects` grows from one run to the next | The runs don't keep up with what is queued. Schedule the cleanup more often. Until the backlog goes, its files count against [`FILE_STORAGE_LIMIT_MB`](limits.md#the-files).                                                                                                                                                                                                                 |
| `cleanup.failed_objects` above zero                      | The store refused or failed a delete. A failed file is tried again an hour later. If the count stays above zero run after run, check the store with the [health check](#health-check), and that its key may delete objects ([File storage](file-storage.md#set-up-a-store)).                                                                                                                 |
| A `database_near_limit` warning                          | The database holds 80% of `DATABASE_SIZE_LIMIT_MB`. At 90% the site makes no new clip, and past the plan's own limit its host may refuse requests (on Supabase Free, a 402 to every project of the organization): give the database more room, [vacuum it](#nightly-vacuum) where no job does, or set the limit to what it really has ([The database's size limit](limits.md#the-database)). |
| A `file_storage_near_limit` warning                      | The site's files hold 80% of `FILE_STORAGE_LIMIT_MB`. Past it every upload is refused until files expire: raise the limit if the store has the room, and see who fills it ([What one address may store in a day](limits.md#what-one-address-may-store-in-a-day)).                                                                                                                            |

## Nightly vacuum

A clip that expired, and each version of one a save replaced, leaves its room inside the
database's files. Where the database runs `pg_cron`, as on Supabase, a job (`copypaste-vacuum`)
gives that room back to the disk every night at 20:32 UTC, with `VACUUM FULL` on each of the app's
tables. Without it, a database that once reached
[its size limit](limits.md#the-database) could make no new clip even after its
clips are gone.

- **Requests wait while it runs**: each table is locked as it is written anew. On local databases,
  450 MB of clips took 3 to 9 seconds, and an empty one a tenth of a second. A request that waits
  past the API's own limit (8 seconds on Supabase) fails, and the page sends its save again.
- **It waits for a transaction already open** on a table, and requests wait behind it: keep its
  hour clear of a dump (`pg_dump`) or any other long read.
- **It needs free disk** while it runs: a second copy of the largest table's live rows, and about
  as much again in Postgres's log (WAL) for all it writes.
- **To move it** to your site's quiet hour, run this as the role that migrates, with a time in UTC:

  ```sql
  select cron.alter_job(jobid, schedule => '32 3 * * *')
  from cron.job where jobname = 'copypaste-vacuum';
  ```

  A release that adds a table schedules the job again, at its own hour: move it again after that.

- **To check it**, read its last runs. One canceled by a statement timeout leaves the tables it
  had not reached as they were: raise the timeout of the role that runs it.

  ```sql
  select status, return_message, start_time, end_time
  from cron.job_run_details join cron.job using (jobid)
  where jobname = 'copypaste-vacuum' order by start_time desc limit 5;
  ```

Where the database runs no `pg_cron` job, as when `pg_cron` was set up only after its first
migration ([Migrations](database.md#migrations)), the job never runs. Run its statement yourself
when the database nears its limit, as the tables' owner;
`select command from cron.job where name = 'copypaste-vacuum'` gives it.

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

| Event                     | Level | When                                                                                                                        | What to do                                                                                                                                                                                                               |
| ------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `api_error`               | error | An API route failed unexpectedly.                                                                                           | Read its `error.type` and `exception.stacktrace`.                                                                                                                                                                        |
| `request_failed`          | warn  | An API route responded 500 or more on purpose, e.g. 503 `busy`.                                                             |                                                                                                                                                                                                                          |
| `request_error`           | error | Any other server error the framework caught.                                                                                |                                                                                                                                                                                                                          |
| `announce_error`          | error | A live-sync announcement failed.                                                                                            | Check the realtime server and its settings. The change itself was saved.                                                                                                                                                 |
| `burn_link_failed`        | error | A burn-after-read clip's file links couldn't be signed.                                                                     | Check the file store's settings ([Health check](#health-check)).                                                                                                                                                         |
| `csp_config_error`        | error | A host setting is missing or malformed; the CSP leaves it out.                                                              | Fix the variable `exception.message` names.                                                                                                                                                                              |
| `log_config_error`        | warn  | `LOG_LEVEL` or `LOG_FORMAT` is malformed; defaults apply.                                                                   | Fix the variable `exception.message` names.                                                                                                                                                                              |
| `live_sync_config_error`  | warn  | A live-sync setting is missing or malformed; `/api/live-sync` names none. Written by the build, which prerenders the route. | Fix the variable `exception.message` names, then build again.                                                                                                                                                            |
| `tracing_config_error`    | error | A tracing setting is malformed; the server makes no spans.                                                                  | Fix the variable `exception.message` names.                                                                                                                                                                              |
| `cleanup`                 | info  | The cleanup ran, with counts.                                                                                               | Watch its counts ([Cleanup](#cleanup)).                                                                                                                                                                                  |
| `database_near_limit`     | warn  | The database passed 80% of its size limit.                                                                                  | Give the database more room ([Cleanup](#cleanup)).                                                                                                                                                                       |
| `file_storage_near_limit` | warn  | The site's files passed 80% of their storage limit.                                                                         | Give the files more room ([Cleanup](#cleanup)).                                                                                                                                                                          |
| `limit_refused`           | warn  | A limit on an address or on the whole site refused requests (`error.type` says which).                                      | Read `limits.refused_requests`: the requests refused so since the last such line. The line names no address: your proxy's log says whether one or many are behind it, and so whether it is abuse or a limit set too low. |
| `client_address_unknown`  | warn  | A request an address's amount holds had no address in the header `CLIENT_ADDRESS_HEADER` names.                             | Name the header your proxy writes: all such requests share one address's budgets ([The client's address](limits.md#the-clients-address)).                                                                                |

Each server writes `limit_refused` at most once a minute for each limit, and
`client_address_unknown` once a minute, so a flood fills no log. Those
refused after a line are counted in the next one, however much later, or in none if the server stops
first.

The realtime server logs `realtime_server_started` and `realtime_server_error`, and every five
minutes `realtime_stats`, counts only: its open connections, channels in use and the largest
channel's members, and, since it started, the connections it closed for sending too much, the
joins it refused on a full channel, the connections it refused while full, those it stopped at
each limit on an address or a day, and those with no address in the header
`CLIENT_ADDRESS_HEADER` names; and the bytes it sent since the UTC day began. It logs
`realtime_day_spent` (warn) as it sends the last of `REALTIME_DAILY_MB`: live sync is off for
everyone until the next day
([What our server holds](architecture/live-sync.md#what-our-server-holds)). Its `service.name` is
`copypaste-realtime-node` by default. Counts that rise from one line to the next mean a flood,
or limits set too low for the site.

Each app's registry lists its events and the fields each may carry:
`packages/server/src/log-events.ts` and `packages/host/src/log/log-events.ts` for the app,
`apps/realtime-node/src/log-events.ts` for the realtime server.

**Privacy.** A log line never carries a clip's name or content:

| On a line              | What is kept or cut                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The route              | Its template (`/api/clip/files/[fileId]`), never its path.                                                                              |
| `message`              | The event's own words, never the error's. An error's message can quote a clip's name or content (a database error, a JSON parse error). |
| `error.type`           | Kept: the error's code, else its name.                                                                                                  |
| `exception.type`       | Kept.                                                                                                                                   |
| `exception.stacktrace` | The stack's frames alone, the same as on spans ([Traces](#traces)).                                                                     |
| `exception.message`    | Only a `LoggableError`'s: an error the code words from names alone, never a value.                                                      |

Two kinds of `LoggableError` exist. A malformed setting's names the variable to fix
(`csp_config_error`, `log_config_error`, `live_sync_config_error`, `tracing_config_error`:
"Missing S3_BUCKET"). The `postgres` driver's names a database function it can't call ("No
function copypaste.…"). Spans and the page's error reports leave out every message, a
`LoggableError`'s too.

`request_error` names what failed in `request.handler` (`page`, `route`, `action` or `proxy`)
and, when React gave the error an ID, carries it in `react.error.digest`. The page's own
report of that error carries the same ID.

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
argument, row or error message. Next.js's spans do record such values, so every span is sent
through `redactSpans` (`@lynstack/copypaste/host/instrumentation`) before it leaves the server:

| Attribute                                                      | What Next.js records there                                                                                                                  | What is kept or cut                                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `http.target`, `http.url`, `url.full`, `url.path`, `url.query` | A request's path, or a fetch's whole URL, a signed link to the file store among them                                                        | Cut to the URL's origin, on the span and on its links. Removed when it has no origin. |
| The span's name, and `next.span_name`                          | A fetch's whole URL                                                                                                                         | The URL in it is cut to its origin too. A route's template in a name is left alone.   |
| `http.request.header.*`                                        | Nothing by default. An instrumentation set to record headers would write the clip's name (`x-clip-name`) and a link's token (`x-clip-link`) | Removed.                                                                              |
| `next.route`                                                   | The route's template, or the request's path with `NEXT_OTEL_VERBOSE`                                                                        | Kept only where `http.route` says the same, the route's template.                     |
| The span's status, and an `exception` event                    | A failed span's error message                                                                                                               | The message is dropped. An exception's type and its stack's frames are kept.          |

An end-to-end test (`apps/host-next/e2e/traces.spec.ts`) checks that what a collector receives
names no clip, its text or a signed link.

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
asks the store for one object's size, so call it every 30 seconds or so, not every second. A
site [without files](file-storage.md#a-site-without-files) asks after its database alone. The
self-hosted stack's container checks it. Our realtime server responds to `GET /health`.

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

The reporter is sent each of these, by its `source`:

| `source`                      | When                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `page`, `root`, `clip-screen` | A page's error boundary caught an error.                                                                         |
| `live-sync`                   | Live sync is set up wrong on the host (`error.type` `LiveSyncSetupError`). The page says live sync isn't set up. |
| `uncaught`                    | With `reportUncaughtErrors`: an error thrown or rejected on the app's pages.                                     |

A `live-sync` report means one of: a realtime server with no driver, without its settings or
with a URL of the wrong form; no transport listed for the driver; or no list rendered at all.

**Privacy.** Each error reaches the reporter as a `ClientErrorReport`:

| Attribute              | What is kept or cut                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `error.type`           | The error's code, else its name.                                                                                     |
| `exception.stacktrace` | The stack's frames alone. Each frame names the page by `reportedUrl`, and the app's build files without their query. |
| `react.error.digest`   | The ID React gave the error, which the server's `request_error` line carries too.                                    |
| `url.full`             | The page's URL as `reportedUrl` makes it ([Analytics](#analytics)), never the page's address.                        |
| The error's message    | **Never sent.** It can quote a clip's text (a JSON parse error does).                                                |

A tracker that records more of its own (the page's URL, its requests, the console) must be set
not to: see [Analytics](#analytics).

## New versions

Each build carries a deployment ID (`NEXT_DEPLOYMENT_ID`, or Vercel's). While a tab is visible, at
most every 30 minutes, it asks `GET /api/version`. It also asks when an API response is one it
can't make out (a refusal code it doesn't know, or a body past the contract it was built with): at
once, or a minute after the last check such a response asked for. Such a refusal stops the save it
responded to, keeping the text on screen, rather than retrying on a guess. When the response names
another deployment, a bar offers a reload. The page never reloads by itself, so no unsaved text is
lost. A build without a deployment ID never asks.

The response also names the release the site's code is at (`release`, such as `0.1.0`), which
every page's footer shows as its tag (`v0.1.0`). Code not yet released names the last release
before it. The page reads only the deployment, so it still makes out an older server's response,
after a rollback.
