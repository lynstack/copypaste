# @copypaste/react

CopyPaste's screens for React: the home page, the clip page with its editor, live sync and
encryption, the shell around them (header, footer, theme, error pages), and their words in
English and Vietnamese. They run in any React host;
[`@copypaste/next`](../next) wires them into Next.js.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

Import the stylesheet from your own CSS, which your Tailwind builds:

```css
@import "@copypaste/react/styles.css";
```

Make the live-sync transports you install, in a `"use client"` file, each entry an `import()` of
its subpath, keyed by the realtime driver's name, so the browser downloads only the one chosen:

```tsx
// realtime-clients.tsx
"use client";
import { createRealtimeClients } from "@copypaste/react/realtime-clients";

export const RealtimeClients = createRealtimeClients({
  copypaste: async () =>
    (await import("@copypaste/realtime/copypaste/client")).copypasteRealtimeClient,
});
```

Then render a page inside the host's config, with `RealtimeClients` before it. This is what
`@copypaste/next/layout` does for a Next.js host; `@lynstack/copypaste` publishes the pages and
`realtime-clients` only, not `shared/*`, so a host outside this workspace renders through that
layout ([Embedding](../../docs/embedding.md)):

```tsx
import { ClipPage } from "@copypaste/react/pages/clip";
import { ClientConfigProvider } from "@copypaste/react/shared/ui";
import { NavigationProvider } from "@copypaste/react/shared/navigation";
import { RealtimeClients } from "./realtime-clients";

<ClientConfigProvider
  config={{ basePath: "", realtimeDriver: "copypaste", realtimeUrl: "wss://…" }}
>
  <RealtimeClients />
  <NavigationProvider navigation={{ useRouter, Link }}>
    <ClipPage />
  </NavigationProvider>
</ClientConfigProvider>;
```

- **`basePath`** is the path the host mounts the app under (`""` at the root). Pages live below it
  (under `"/paste"`: `/paste`, a clip's link `/paste/clip#my-clip`), the API
  (`@copypaste/server`) at `basePath + /api`, and cookies are scoped to it.
- **Without a `NavigationProvider`**, it uses the browser's own links and page loads.
- **Without `RealtimeClients`**, or without a transport for `realtimeDriver`, live sync fails
  with `LiveSyncSetupError`, which the page reports; it still saves and loads.

## Exports

| Import                              | Contents                                                                                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@copypaste/react/pages/<page>`     | `HomePage` (`home`), `ClipPage` (`clip`), `NotFoundPage` (`not-found`), `ErrorPage` (`error`)                                                                                            |
| `@copypaste/react/app/layout`       | The shell around every page: `SiteHeader`, `SiteFooter`, `NewVersionNotice`, `ShareWorker` (registers the share worker), and `GlobalErrorPage`, the document shown when the layout fails |
| `@copypaste/react/app/theme`        | `DocumentTheme`, which a host renders in `<head>`, `ThemeSwitch`, and `THEME_COLORS`                                                                                                     |
| `@copypaste/react/shared/<segment>` | `api`, `config`, `crypto`, `download`, `i18n`, `navigation`, `share-target`, `telemetry`, `ui`                                                                                           |
| `@copypaste/react/locales`          | The supported languages                                                                                                                                                                  |
| `@copypaste/react/realtime-clients` | `createRealtimeClients`: the live-sync transports a host gives the pages                                                                                                                 |
| `@copypaste/react/styles.css`       | The stylesheet                                                                                                                                                                           |

The other segments (`auth`, `crdt`, `editor`, `realtime`) and `entities/clip` are internal to the
package: its pages import them, a host doesn't.

## Notes

- Built with [Feature-Sliced Design](https://fsd.how) v2.1; its rules here are in
  [Conventions](../../docs/conventions.md#files-and-packages).
- The editor and the CRDT are separate segments, so pages without an editor never load them.
- Every word comes from the catalogs in `src/shared/i18n/messages` (`en/`, `vi/`).
- The rules a change follows: [Interface](../../docs/interface.md) (words, the checklist every
  screen meets, styling), and for the clip page's model, [The clip
  page](../../docs/architecture/clip-page.md).

## See also

- [Architecture overview](../../docs/architecture/overview.md)
- [Saving](../../docs/architecture/saving.md) · [Editor](../../docs/architecture/editor.md) · [Live sync](../../docs/architecture/live-sync.md)
