# @copypaste/server

The CopyPaste API: every route a clip needs (create, load, save, reveal, files, live-sync
grants, cleanup), as one `(Request) => Response` handler. You give it what it runs on; it reads no
environment.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { createApiHandler, createApiRoutes, type ServerDeps } from "@copypaste/server/api";
import config from "./copypaste.config"; // the host's config (`@copypaste/config`)

const deps: ServerDeps = {
  db: () => driver, // a DbDriver, e.g. connectPostgres({ url }).driver
  storage: () => store, // a StorageDriver, e.g. createS3Driver({ ... }); null: no file store
  liveSync: () => null, // or { signingKey, topicSecret, driver }
  cronSecret: config.cronSecret, // null for none
  siteLimits: config.siteLimits, // the limits clips are held to, served at GET /api/settings
  databaseSizeLimitBytes: config.databaseSizeLimitBytes, // near it: a warning, then no new clip; null: no limit
  fileStorageLimitBytes: config.fileStorageLimitBytes, // what the site's files may hold together; null: no limit
  addressBudgets: config.addressBudgets, // what one address may store in a day; null for none
  log, // a logger made on SERVER_LOG_EVENTS
  after: (task) => void task(), // or your host's waitUntil
};

export const handler = createApiHandler(createApiRoutes(deps), { basePath: "" });
```

`serverDeps` from `@copypaste/config/drivers` builds everything but `log` and `after` from a
host's config.

In Next.js, mount the handler in one file, `app/copypaste-app/api/[...path]/route.ts`, and export
it as every method (`GET`, `HEAD`, `OPTIONS`, `PUT`, `POST`, `PATCH`, `DELETE`), so it responds to
each, a 405 included (`createNextApi` from `@copypaste/next/api` builds it from a config).

## Exports

| Import                         | Contents                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| `@copypaste/server/api`        | `createApiRoutes`, `createApiHandler`, `ServerDeps`, `ROUTE_TABLE` (every route and method) |
| `@copypaste/server/live-sync`  | `RealtimeDriver`, which a realtime server's driver (`@copypaste/realtime`) implements       |
| `@copypaste/server/log-events` | `SERVER_LOG_EVENTS`: the events the API logs                                                |
| `@copypaste/server/test-site`  | For tests: the API on PGlite and a fake store, which a client's tests talk to               |

## See also

- [Architecture overview](../../docs/architecture/overview.md)
- [Security](../../docs/architecture/security.md)
- [Embedding](../../docs/embedding.md)
