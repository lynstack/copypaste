# Embedding in your Next.js app

CopyPaste is built as packages a Next.js app can mount, at its root or below a path such as
`/paste`, beside the app's own pages. The files that mount them are a host's: write one of your
choices with `pnpm create @lynstack/copypaste copypaste-host`, into a folder of its own, and
copy from it as below. Every file in its `app/` folder only re-exports from a package.

## The pieces

A host installs `@lynstack/copypaste` alone, with its peers and the client of the database it
runs (its [README](../packages/copypaste/README.md)). Its subpaths come from the private
packages, under their paths:

| Subpath                                                                   | Gives the host                                                                                                                                                                                 |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@lynstack/copypaste/next/*`                                              | The root layout, error pages, each route's metadata, the proxy (site password, security headers, request ID) and the API's route handler                                                       |
| `@lynstack/copypaste/host/*`                                              | What any framework's host shares: the config's types, the proxy's decisions, the version, live-sync and app files' routes, the log's events, tracing, and spans and URLs without the clip name |
| `@lynstack/copypaste/react/pages/*`                                       | The screens, their words and the browser's side of the client                                                                                                                                  |
| `@lynstack/copypaste/react/realtime-clients`                              | The browser's live-sync transports, of which the layout takes those the host runs                                                                                                              |
| `@lynstack/copypaste/styles.css`                                          | The app's stylesheet, with the tokens of its components                                                                                                                                        |
| `@lynstack/copypaste/config/*`                                            | Reading settings from the environment, and making the drivers they choose                                                                                                                      |
| `@lynstack/copypaste/logger/logger`, `/db/migrations`                     | The server's log, and the migrations, which `db:migrate` applies to any database with dbmate                                                                                                   |
| `/db/<driver>`, `/storage/<driver>`, `/realtime/<driver>/{server,client}` | Each database's, file store's and realtime server's driver, of which the host lists those it runs, and loads no other                                                                          |

Each factory takes one config object your app builds from its own settings. The packages never
read the environment themselves.

## Mount it

1. **Settings.** Copy the host's `copypaste.config.ts`: it names each setting and the variable it
   comes from. Rename variables if your app needs to. Its `.env.example` says what each holds,
   for the drivers you chose.
2. **Wiring.** Copy its `server/`: it picks the drivers the settings choose and builds the
   configs the factories take, apart so pages never load a driver. `server/drivers.ts` lists
   the drivers you chose, and the app loads no other.
3. **Routes.** Copy its `app/copypaste-app/` into your `app/`: each file passes a config to a
   factory from `@lynstack/copypaste/next/*` or `/host/*`, such as `createRootLayout`,
   `createNextApi` or `createAppVersion`. The layout takes the live-sync transports from
   `ui/realtime-clients.tsx`: copy it too. The app's routes all sit in that one folder, which no URL
   names, so your own routes, dynamic segments (`app/[slug]`) and `app/api/…` included, build beside
   them. This repository's `apps/host-next/app/(host)/` shows a host's own pages. A Next.js app has
   one `global-error.tsx` and one set of root icons (`favicon.ico`, `icon.svg`, `apple-icon.png`):
   keep yours where you have them, since they serve the app's pages too. Without one, copy the
   host's, or render `GlobalErrorPage` from `@lynstack/copypaste/next/error` in yours. The app's
   manifest and its install icons are its own, below its base path.
4. **Proxy and instrumentation.** Copy its `proxy.ts` and `instrumentation.ts`.
   Run the proxy on every path, with no `matcher`: no static matcher covers each spelling of the
   app's paths that Next.js serves (another case, an encoded slash, `.rsc`), and one missed
   would skip the site lock. It leaves your own paths alone; to run a proxy of your own on
   them, hand it over, and it runs only on paths that are yours (`pathOwner`):

   ```ts
   export const proxy = createProxy(configuredShell, { host: yourProxy });
   ```

   `instrumentation.ts`'s `register` starts tracing (`/host/tracing`) when an OTLP endpoint
   is set. If your app registers a tracing SDK of its own, keep yours, and send its spans through
   `redactSpans` from `@lynstack/copypaste/host/instrumentation`: Next.js's spans record each
   request's path, which a clip name typed by hand can hold ([Operations](operations.md#traces)).

5. **Rewrites and settings.** In `next.config.ts`, write the build-time settings in
   (`compiler: config.writtenAtBuild()`: the server's code gets them all, the browser's the base
   path alone) and add the rewrites:

   ```ts
   rewrites: () => ({ beforeFiles: [...mountRewrites(basePath), ...localeRewrites(basePath)] });
   ```

6. **Styles.** Copy its `ui/globals.css`, which imports `@lynstack/copypaste/styles.css`, and
   import it only where the host does: the app's root layout and, if you copied it,
   `global-error.tsx`. Not from your own global CSS: the app's stylesheet brings its own
   Tailwind and its theme's tokens (in shadcn/ui's structure), which would load Tailwind twice and
   override yours on your pages. Your Tailwind build compiles it as a stylesheet of its own.

## Below a path

Set `COPYPASTE_BASE_PATH=/paste` (read at build). Its first segment can't be one the site's root
serves (`api`, `_next`, `_vercel`, `copypaste-app`, the manifest or an icon's name, in any case):
the build fails on it (`isReservedBasePath`). Then:

- CopyPaste's routes stay in `app/copypaste-app`; the rewrites serve them at `/paste`, its
  clip page `/paste/clip` (a link names the clip in its fragment, `/paste/clip#<name>`), and
  `/paste/api`.
- Its root layout is a root of its own, so your pages take theirs in a route group, such as
  `app/(host)/layout.tsx`.
- The proxy locks and sets headers only below `/paste`, leaves your paths (`/en/…`, `/api/…`
  included) alone, and responds 404 to direct requests for `/copypaste-app/…`.
- The cleanup and the health check stay at the root: `/api/cron/cleanup` and `/api/health`.
- Your app and the packages must resolve the same copy of `next`.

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
[`@copypaste/host`'s](../packages/host/README.md) have the full reference, their subpaths being
`@lynstack/copypaste/next/*`'s and `/host/*`'s.
