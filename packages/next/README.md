# @copypaste/next

CopyPaste inside a Next.js app: the root layout, error pages, each route's metadata, the proxy
(site password, security headers, request ID) and the API's routes. Each part is made from one
config that your app builds from its own settings.

These are adapters. [`@copypaste/host`](../host) holds what a host on any framework shares, and
they carry it out in Next.js:

- the proxy's decisions;
- the config's types;
- the version and live-sync routes;
- the app's files;
- the log's events;
- tracing;
- a URL without the clip name.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in. A host installs it as
> [`@lynstack/copypaste`](../copypaste)'s `/next/*` subpaths (all but `testing`; the stylesheet is
> `/styles.css`). [`apps/host-next`](../../apps/host-next) is the reference host.

## Usage

Each Next.js special file calls one factory with your config. The app's routes sit in one folder of
your `app/`, `app/copypaste-app` (`APP_ROUTES` in `@copypaste/core/paths`), so your own routes,
dynamic segments and `app/api` included, sit beside them:

```tsx
// app/copypaste-app/[lang]/layout.tsx
import "./globals.css"; // @import "@copypaste/next/styles.css"; (your Tailwind builds it)
import { createRootLayout } from "@copypaste/next/layout";
import { configuredSite } from "@/server/configured-site"; // your SiteConfig
import { RealtimeClients } from "@/ui/realtime-clients"; // your transports, below

const { RootLayout, generateMetadata, generateStaticParams } = createRootLayout(configuredSite, {
  documentClassName: fonts, // your next/font classes
  realtimeClients: RealtimeClients,
});
export { RootLayout as default, generateMetadata, generateStaticParams };
```

Two options are yours to add: `bodyEnd`, what every page's body ends with (your analytics), and
`logo`, your site's mark (an `<svg>` or `<img>`, sized to fill a square), which the header and
footer show before its name in place of the app's.

`realtimeClients` gives the pages the live-sync transports you install, by the name
`NEXT_PUBLIC_REALTIME_DRIVER` gives each. Make it in a `"use client"` file, each entry an
`import()` of its subpath, so the browser downloads only the one chosen:

```tsx
// ui/realtime-clients.tsx
"use client";
import { createRealtimeClients } from "@copypaste/react/realtime-clients";

export const RealtimeClients = createRealtimeClients({
  copypaste: async () =>
    (await import("@copypaste/realtime/copypaste/client")).copypasteRealtimeClient,
});
```

| File                                              | Export                                                                            |
| ------------------------------------------------- | --------------------------------------------------------------------------------- |
| `app/copypaste-app/[lang]/layout.tsx`             | `createRootLayout` (`/layout`)                                                    |
| `app/copypaste-app/[lang]/page.tsx`               | `HomePage` from `@copypaste/react/pages/home`, `createHomeMetadata` (`/routes`)   |
| `app/copypaste-app/[lang]/clip/page.tsx`          | `ClipPage` from `@copypaste/react/pages/clip`, `generateClipMetadata` (`/routes`) |
| `app/copypaste-app/[lang]/[...rest]/page.tsx`     | `UnknownPage` (`/routes`)                                                         |
| `app/copypaste-app/[lang]/not-found.tsx`          | `NotFoundPage` from `@copypaste/react/pages/not-found`                            |
| `app/copypaste-app/[lang]/error.tsx`              | `ErrorPage` (`/error`)                                                            |
| `app/global-error.tsx`                            | `GlobalErrorPage` (`/error`); pass it `basePath` and `defaultLocale`              |
| `app/copypaste-app/api/[...path]/route.ts`        | `createNextApi` (`/api`), exported as every HTTP method                           |
| `app/copypaste-app/api/version/route.ts`          | `createAppVersion` (`@copypaste/host/api`)                                        |
| `app/copypaste-app/api/live-sync/route.ts`        | `createLiveSync` (`@copypaste/host/api`), given the log                           |
| `app/copypaste-app/api/app-files/[file]/route.ts` | `createAppFiles` (`/app-files`): the app's files                                  |
| `proxy.ts`                                        | `createProxy` (`/proxy`)                                                          |
| `instrumentation.ts`                              | `createOnRequestError` (`/instrumentation`)                                       |

And `next.config.ts` adds the rewrites:

```ts
import {
  appFileFallbacks,
  localeRewrites,
  mountRewrites,
} from "@copypaste/next/locale-rewrites";

rewrites: async () => ({
  beforeFiles: [...mountRewrites(basePath), ...localeRewrites(basePath, config.defaultLocale())],
  // The app's robots.txt, sitemap.xml and install icons, unless your site serves its own.
  afterFiles: appFileFallbacks(basePath),
  fallback: [],
}),
```

## Mounting below a path

To serve CopyPaste at `/paste` beside your own pages:

1. Set the config's base path to `/paste` (`COPYPASTE_BASE_PATH` in the reference host) and pass
   the same path to the rewrites (`config.basePath()`). The routes stay in `app/copypaste-app`;
   the rewrites serve them at `/paste`, `/paste/clip` (a clip's link, `/paste/clip#my-clip`) and
   `/paste/api`.
2. CopyPaste's root layout is a root of its own, so put your pages in a route group with their
   own layout (`app/(host)/layout.tsx`).
3. Run the proxy on every path (no `matcher`). It leaves your paths alone, `/_next/`, `/en/…` and
   `/api/…` included, and locks and sets headers only below the base path. It responds 404 to
   direct requests for `app/copypaste-app`'s routes, however they are encoded. Your own routes
   can use any other path.
4. The daily cleanup stays at `/api/cron/cleanup`, whatever the base path.

Note: Next.js's `/_next/` is your app's, so the site password does not cover the app's scripts
and styles. They hold the app's code and the base path: no clip, and no other setting. A Next.js
app that serves CopyPaste
alone sets `assetPrefix: basePath` to move them below the base path, under the password
([Embedding](../../docs/embedding.md#below-a-path)).

## Exports

| Import                            | Contents                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `@copypaste/next/layout`          | `createRootLayout`                                                                                            |
| `@copypaste/next/routes`          | `createHomeMetadata`, `generateClipMetadata`, `UnknownPage`                                                   |
| `@copypaste/next/error`           | `ErrorPage`, `GlobalErrorPage`; `setClientErrorReporter`, `reportUncaughtErrors` for a host's error tracker   |
| `@copypaste/next/api`             | `createNextApi`                                                                                               |
| `@copypaste/next/app-files`       | `createAppFiles`: the route of the app's files; `APP_FILES_ROUTE`, the route the rewrites use                 |
| `@copypaste/next/proxy`           | `createProxy`, with a host's own proxy for its paths                                                          |
| `@copypaste/next/locale-rewrites` | `localeRewrites`, `mountRewrites`                                                                             |
| `@copypaste/next/instrumentation` | `createOnRequestError`                                                                                        |
| `@copypaste/next/analytics`       | `useReportedPage`: the page shown as a tracker may report it, its path and URL without the clip name          |
| `@copypaste/next/styles.css`      | The stylesheet, built by your Tailwind                                                                        |
| `@copypaste/next/testing`         | `serve`: run a request through the rewrites in tests; `pngSize`, and `THEME_COLORS`, the browser bar's colors |

## Notes

- Reads no environment except `NODE_ENV`.
- Your app and this package must resolve the same copy of `next`.

## See also

- [Embedding CopyPaste in a Next.js app](../../docs/embedding.md)
- [Security](../../docs/architecture/security.md) (headers and the site password)
