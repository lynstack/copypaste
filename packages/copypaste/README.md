# @lynstack/copypaste

[CopyPaste](https://github.com/lynstack/copypaste) inside your Next.js app: a temporary online
clipboard whose clips sync live, expire on their own, can burn after one read and can be encrypted
end to end in the browser.

[`apps/host-next`](https://github.com/lynstack/copypaste/tree/main/apps/host-next) is the reference
host: it runs on this package and nothing else of the app, its tests aside.

## Install

```sh
npm install @lynstack/copypaste next react react-dom tailwindcss @ark-ui/react \
  @codemirror/state @codemirror/view yjs @opentelemetry/api
```

Then the database driver you run, which you list in your server's `createDrivers`:

```sh
npm install @supabase/postgrest-js  # DB_DRIVER=postgrest, the default
npm install postgres                # DB_DRIVER=postgres
```

The peers are libraries your app must hold one copy of. The optional ones are each for one part you
may leave out: `next` for the `/next/*` subpaths, which a Next.js app mounts the app with (the
`/host/*` ones are any framework's), `@supabase/postgrest-js` and `postgres` for their database's
driver, and OpenTelemetry's SDK (`@opentelemetry/sdk-trace`, `/core`, `/resources`,
`/context-async-hooks`, `/exporter-trace-otlp-proto`) for `/host/tracing`, which starts it on your
settings. A test of the package fails when another subpath reaches one. The realtime servers'
transports need nothing more: Supabase's realtime-js is built in, with a fix for tabs that sleep.
Your app installs and loads only the drivers it lists, and a page downloads only the transport it
runs ([Embedding](https://github.com/lynstack/copypaste/blob/main/docs/embedding.md)).

## Usage

Each subpath is one part of the app, documented in the README of the package it comes from, where
`@copypaste/next/layout` is `@lynstack/copypaste/next/layout` here:

| Subpath                                                                              | Holds                                                         | Docs                                                                                    |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `/config/define`, `/config/drivers`                                                  | Where each setting comes from, and the drivers it chooses     | [config](https://github.com/lynstack/copypaste/blob/main/packages/config/README.md)     |
| `/next/layout`, `/next/routes`, `/next/error`, `/next/api`, `/next/app-files`        | Next.js's special files: layout, pages' metadata, errors, API | [next](https://github.com/lynstack/copypaste/blob/main/packages/next/README.md)         |
| `/next/proxy`, `/next/instrumentation`, `/next/locale-rewrites`, `/next/analytics`   | Next.js's proxy, server hooks, rewrites and a tracker's page  | [next](https://github.com/lynstack/copypaste/blob/main/packages/next/README.md)         |
| `/host/config`, `/host/api`, `/host/app-files`, `/host/proxy`                        | What any framework's host shares: the config, routes, proxy   | [host](https://github.com/lynstack/copypaste/blob/main/packages/host/README.md)         |
| `/host/log`, `/host/instrumentation`, `/host/tracing`, `/host/privacy`               | The log's events, tracing, and a page's URL without its clip  | [host](https://github.com/lynstack/copypaste/blob/main/packages/host/README.md#exports) |
| `/react/pages/home`, `/react/pages/clip`, `/react/pages/not-found`                   | The screens                                                   | [react](https://github.com/lynstack/copypaste/blob/main/packages/react/README.md)       |
| `/logger/logger`                                                                     | Structured JSON logs                                          | [logger](https://github.com/lynstack/copypaste/blob/main/packages/logger/README.md)     |
| `/db/migrations`                                                                     | The schema's migrations, applied to any database with dbmate  | [Database](https://github.com/lynstack/copypaste/blob/main/docs/database.md)            |
| `/db/postgrest`, `/db/postgres`                                                      | Each database's driver, which a host lists if it runs it      | [config](https://github.com/lynstack/copypaste/blob/main/packages/config/README.md)     |
| `/realtime/supabase/server`, `/realtime/copypaste/server`                            | Each realtime server's announcements, listed the same way     | [realtime](https://github.com/lynstack/copypaste/blob/main/packages/realtime/README.md) |
| `/storage/s3`                                                                        | The file store's driver (`s3`), listed the same way           | [file storage](https://github.com/lynstack/copypaste/blob/main/docs/file-storage.md)    |
| `/realtime/supabase/client`, `/realtime/copypaste/client`, `/react/realtime-clients` | Each realtime server's transport, and how a host gives them   | [next](https://github.com/lynstack/copypaste/blob/main/packages/next/README.md#usage)   |
| `/styles.css`                                                                        | The stylesheet your Tailwind builds                           | [next](https://github.com/lynstack/copypaste/blob/main/packages/next/README.md#usage)   |

```css
/* globals.css */
@import "@lynstack/copypaste/styles.css";
```

## How it is built

The package holds no code: each file in `src/` re-exports one subpath of a private workspace
package (`@copypaste/*`) under the same path, and [tsdown](https://tsdown.dev) builds them all into
`dist/`, each module at its own path so its `"use client"` stays. Publish it with `pnpm publish`:
npm ignores `publishConfig.exports`, which point at `dist/`. Its dependencies are the private
packages' npm dependencies, but those built into `dist/vendor/` with their licenses: each package
the workspace patches, which would run unpatched from npm, and its importer (`BUILT_IN_NPM` in
`@copypaste/tsdown-config`); `apps/host-next/test/published-package.test.ts` checks both.
