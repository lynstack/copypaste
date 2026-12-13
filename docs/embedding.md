# Embedding in your Next.js app

This page is for a developer who already has a Next.js app and wants CopyPaste inside it. It
says which files to copy from a generated host, in what order, and what changes when the app
sits below a path such as `/paste`.

CopyPaste is built as packages a Next.js app can mount, at its root or below a path, beside the
app's own pages. The files that mount them are a host's. Write a host of your choices into a
folder of its own with `pnpm create @lynstack/copypaste copypaste-host`, and copy from it as
below. Every file in its `app/` folder only re-exports from a package.

## The pieces

A host installs `@lynstack/copypaste` alone, with its peers and the client of the database it
runs (its [README](../packages/copypaste/README.md)). Its subpaths come from the private
packages, under their paths:

| Subpath                                                                                        | Gives the host                                                                                                                           |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `@lynstack/copypaste/next/*`                                                                   | The root layout, error pages, each route's metadata, the proxy (site password, security headers, request ID) and the API's route handler |
| `@lynstack/copypaste/host/*`                                                                   | What any framework's host shares ([Hosts](architecture/hosts.md) lists it)                                                               |
| `@lynstack/copypaste/react/pages/*`                                                            | The screens, their words and the browser's side of the client                                                                            |
| `@lynstack/copypaste/react/realtime-clients`                                                   | The browser's live-sync transports, of which the layout takes those the host runs                                                        |
| `@lynstack/copypaste/styles.css`                                                               | The app's stylesheet, with the tokens of its components                                                                                  |
| `@lynstack/copypaste/config/*`                                                                 | Reading settings from the environment, and making the drivers they choose                                                                |
| `@lynstack/copypaste/logger/logger`                                                            | The server's log                                                                                                                         |
| `@lynstack/copypaste/db/migrations`                                                            | The migrations, which `db:migrate` applies to any database with dbmate                                                                   |
| `@lynstack/copypaste/db/<driver>`                                                              | A database driver: `postgrest`, `postgres`                                                                                               |
| `@lynstack/copypaste/storage/<driver>`                                                         | A file store's driver: `s3`                                                                                                              |
| `@lynstack/copypaste/realtime/<driver>/server`, `@lynstack/copypaste/realtime/<driver>/client` | A realtime driver's two sides: `supabase`, `copypaste`                                                                                   |

The host lists the drivers it runs, and loads no other.

Each factory takes one config object your app builds from its own settings, and reads no
environment variable itself: a setting comes from the environment only where your config reads
it, through `@lynstack/copypaste/config/*`.

## Mount it

1. **Settings.** Copy the host's `copypaste.config.ts`: it names each setting and the variable it
   comes from. Rename variables if your app needs to. Its `.env.example` says what each holds,
   for the drivers you chose.
2. **Wiring.** Copy its `server/`: it picks the drivers the settings choose and builds the
   configs the factories take, apart so pages never load a driver. `server/drivers.ts` lists
   the drivers you chose, and the app loads no other.
3. **Routes.** The app's routes all sit in one folder, `app/copypaste-app/`, which no URL names.
   Your own routes build beside them, dynamic segments (`app/[slug]`) and `app/api/…` included.
   This repository's `apps/host-next/app/(host)/` shows a host's own pages.

   Copy:
   - The host's `app/copypaste-app/` into your `app/`. Each file passes a config to a factory
     from `@lynstack/copypaste/next/*` or `@lynstack/copypaste/host/*`, such as
     `createRootLayout`, `createNextApi` or `createAppVersion`.
   - `ui/realtime-clients.tsx`: the layout takes the live-sync transports from it.

   Keep yours:
   - `global-error.tsx`. A Next.js app has one, and it serves the app's pages too.
   - The root icons (`favicon.ico`, `icon.svg`, `apple-icon.png`). A Next.js app has one set,
     which serves the app's pages too.

   Optional:
   - Without a `global-error.tsx` or root icons of your own, copy the host's. Or render
     `GlobalErrorPage` from `@lynstack/copypaste/next/error` in your own `global-error.tsx`.
   - The app's manifest and install icons are its own, below its base path: nothing to copy.
     Icons of your own in `public/`, at the same paths, win ([Site](configuration.md#site)).
   - Its `robots.txt` and `sitemap.xml` are served only where you serve none of your own
     (step 5).

4. **Proxy and instrumentation.** Copy its `proxy.ts` and `instrumentation.ts`.

   Run the proxy on every path, with no `matcher`. No static matcher covers each spelling of the
   app's paths that Next.js serves (another case, an encoded slash, `.rsc`), and one missed
   would skip the site lock. The proxy leaves your own paths alone. To run a proxy of your own
   on them, hand it over: it then runs only on paths that are yours (`pathOwner`).

   ```ts
   // proxy.ts
   import { createProxy } from "@lynstack/copypaste/next/proxy";
   import { configuredShell } from "@/server/configured-shell";

   export const proxy = createProxy(configuredShell, { host: yourProxy });
   ```

   `configuredShell` is from the `server/` you copied in step 2.

   `instrumentation.ts`'s `register` starts tracing (`@lynstack/copypaste/host/tracing`) when an
   OTLP endpoint is set. If your app registers a tracing SDK of its own, keep yours, and send its
   spans through `redactSpans` from `@lynstack/copypaste/host/instrumentation`: Next.js's spans
   record each request's path, which a clip name typed by hand can hold
   ([Operations](operations.md#traces)).

5. **Rewrites and settings.** In `next.config.ts`, write the build-time settings in and add the
   rewrites. `config` is the `copypaste.config.ts` of step 1, and the base path comes from it:

   ```ts
   // next.config.ts
   import {
     appFileFallbacks,
     localeRewrites,
     mountRewrites,
   } from "@lynstack/copypaste/next/locale-rewrites";
   import type { NextConfig } from "next";
   import config from "./copypaste.config";

   const basePath = config.basePath();

   const nextConfig: NextConfig = {
     compiler: config.writtenAtBuild(),
     rewrites: () => ({
       beforeFiles: [
         ...mountRewrites(basePath),
         ...localeRewrites(basePath, config.defaultLocale()),
       ],
       afterFiles: appFileFallbacks(basePath),
       fallback: [],
     }),
   };

   export default nextConfig;
   ```

   `compiler: config.writtenAtBuild()` gives the server's code every build-time setting, and the
   browser's code the base path and the site's language alone. `localeRewrites` takes that
   language too: a reader whose browser's the site doesn't speak gets it. `appFileFallbacks` serves
   the app's `robots.txt`, `sitemap.xml` and install icons only where your site has none of its own
   (`public/robots.txt`, `app/robots.ts`, `app/sitemap.ts`, `public/icon-192.png`, …): yours win.

6. **Styles.** Copy its `ui/globals.css`, which imports `@lynstack/copypaste/styles.css`, and
   import it only where the host does: the app's root layout and, if you copied it,
   `global-error.tsx`. Don't import it from your own global CSS. The app's stylesheet brings its
   own Tailwind and its theme's tokens (in shadcn/ui's structure), which would load Tailwind
   twice and override yours on your pages. Your Tailwind build compiles it as a stylesheet of
   its own.

## Below a path

Set `COPYPASTE_BASE_PATH=/paste` (read at build). Its first segment can't be a name the site's
root serves, in any case. The build fails on one (`isReservedBasePath`):

- folders: `api`, `_next`, `_vercel`, `copypaste-app`;
- the app's files: `manifest.webmanifest`, `download-worker.js`, `share-worker.js`, `robots.txt`,
  `sitemap.xml`;
- icons: `favicon.ico`, `icon.svg`, `apple-icon.png`, `icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`.

Then:

- CopyPaste's routes stay in `app/copypaste-app`; the rewrites serve them at `/paste`, its
  clip page `/paste/clip` (a link names the clip in its fragment, `/paste/clip#<name>`), and
  `/paste/api`.
- Its root layout is a root of its own, so your pages take theirs in a route group, such as
  `app/(host)/layout.tsx`.
- The proxy locks and sets headers only below `/paste`, leaves your paths (`/en/…`, `/api/…`
  included) alone, and responds 404 to direct requests for `/copypaste-app/…`.
- The cleanup and the health check stay at the root: `/api/cron/cleanup` and `/api/health`.
- Your app and the packages must resolve the same copy of `next`.

### A home page of your own

The app's home page is at its base path, so a site that wants a landing page of its own at `/`
mounts the app below a path and serves that page itself, in its route group
(`app/(host)/page.tsx`). Link it to the app's home (`/paste`) or a new clip there; the app's
header and footer stay the app's, and link home to `/paste`. Search engines then index your page
at `/` and the app's below it, each listed in its own sitemap: the app's names only its pages.

Next.js serves one `/_next/` folder for the whole app, which decides what `SITE_PASSWORD` covers:

- **Your Next.js app serves CopyPaste alone** (its own deployment, behind your site's proxy, as
  a generated host runs): set `assetPrefix: basePath` too, as its `next.config.ts` does. Its
  scripts and styles move below `/paste`, so your proxy forwards that one path and the password
  covers them.
- **CopyPaste sits beside your own pages:** leave `assetPrefix` unset, or your pages would load
  their files from below `/paste`, behind the password. CopyPaste's scripts and styles then load
  from your `/_next/` without the password: they hold its code and the base path, never a clip
  nor another setting ([Security](architecture/security.md#site-password)).

[`@copypaste/next`'s README](../packages/next/README.md) and
[`@copypaste/host`'s README](../packages/host/README.md) have the full reference. Their subpaths
are published as `@lynstack/copypaste/next/*` and `@lynstack/copypaste/host/*`.
