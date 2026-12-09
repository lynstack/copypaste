# @lynstack/copypaste

[CopyPaste](https://github.com/lynstack/copypaste) inside your Next.js app: a temporary online
clipboard whose clips sync live, expire on their own, can burn after one read and can be encrypted
end to end in the browser.

[`apps/host-next`](https://github.com/lynstack/copypaste/tree/main/apps/host-next) is the reference
host: it runs on this package and nothing else of the app, its tests aside.

The quickest start is a generated project, which already mounts this package:

```sh
npm create @lynstack/copypaste@latest
```

To mount it in an app you already have, generate one the same way and copy from it, as
[Embedding](https://github.com/lynstack/copypaste/blob/main/docs/embedding.md) walks through.

## Install

Requires Node 22.12 or later.

```sh
npm install @lynstack/copypaste next react react-dom tailwindcss @ark-ui/react \
  @codemirror/state @codemirror/view yjs @opentelemetry/api
```

Then the database driver you run, which you list in your server's `createDrivers`:

```sh
npm install @supabase/postgrest-js  # DB_DRIVER=postgrest, the default
npm install postgres                # DB_DRIVER=postgres
```

The peers above are libraries your app must hold one copy of. The optional peers are each for
one part you may leave out:

| Optional peer                                                                                                                                                   | Needed for                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `next`                                                                                                                                                          | The `/next/*` subpaths, which a Next.js app mounts the app with |
| `@supabase/postgrest-js`                                                                                                                                        | The `postgrest` database driver                                 |
| `postgres`                                                                                                                                                      | The `postgres` database driver                                  |
| `@opentelemetry/sdk-trace`, `@opentelemetry/core`, `@opentelemetry/resources`, `@opentelemetry/context-async-hooks`, `@opentelemetry/exporter-trace-otlp-proto` | `/host/tracing`, which starts tracing on your settings          |

Live sync needs no further install: Supabase's realtime-js is built in. Your app loads only the
drivers it lists, and a page downloads only the live-sync transport it runs.

## Usage

Your stylesheet imports the app's, which your Tailwind builds:

```css
/* globals.css */
@import "@lynstack/copypaste/styles.css";
```

Each page of the app is a re-export, as a generated project's `app/` folder has them:

```tsx
// app/copypaste-app/[lang]/clip/page.tsx
export { ClipPage as default } from "@lynstack/copypaste/react/pages/clip";
export { generateClipMetadata as generateMetadata } from "@lynstack/copypaste/next/routes";
```

The layout above them comes from `createRootLayout` (`@lynstack/copypaste/next/layout`), on the
settings and drivers your app chooses; a generated project holds that wiring to copy.

Each subpath is one part of the app. Its documentation is the README of the workspace package it
comes from: read `@copypaste/next/layout` there as `@lynstack/copypaste/next/layout` here.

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

## How it is built

The package holds no code of its own: it re-exports the workspace's private packages, built into
`dist/`. [Releasing](https://github.com/lynstack/copypaste/blob/main/docs/releasing.md) says how
it is built and published.
