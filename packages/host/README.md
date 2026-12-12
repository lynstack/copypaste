# @copypaste/host

What every host of CopyPaste shares, whatever its framework: the proxy's decision on each request
(the site password, the security headers, the request's ID, and whether a path is the app's or
the host's own), the config a host
gives the app, the deployment's version and live sync's settings as routes, the app's manifest and
icons, the log's events, tracing and a page's URL without the clip name. None needs a
framework: the routes and the proxy work on standard `Request`s and `Response`s, so a
framework's adapter only carries them out: [`@copypaste/next`](../next) is Next.js's.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in. A host installs [`@lynstack/copypaste`](../copypaste), whose
> `/host/*` subpaths are these, under the same names (all but `testing`).

## The proxy

`decideProxy(config, request)` says what to do with a request, before every request, static files
included:

| `kind`   | What the adapter does                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------- |
| `host`   | Nothing of the app's: the path is the host's own (`pathOwner`); the host's own proxy, if any, decides         |
| `answer` | Responds with `response`; the app is never reached                                                            |
| `pass`   | Goes on to the app, with `requestHeaders` in place of the request's, adding `responseHeaders` to its response |

An adapter is tested by `describeProxy` from `/testing`, the suite every adapter runs: give it how
to make the adapter's proxy on a config and how to tell, from a response, that a request went on
and which request ID it forwarded.

```ts
import { describeProxy } from "@copypaste/host/testing";

describeProxy({
  name: "Next.js",
  make: (config) => {
    const proxy = createProxy(config);
    return (request) => proxy(new NextRequest(request));
  },
  passedThrough: (response) => response.headers.get("x-middleware-next") === "1",
  forwardedId: (response) => response.headers.get("x-middleware-request-x-request-id"),
});
```

## Exports

| Import                            | Contents                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `@copypaste/host/config`          | `SiteConfig`, `ShellConfig`, `AppConfig`                                                         |
| `@copypaste/host/proxy`           | `decideProxy`, `pathOwner`, the security headers and the site lock's cookie and pass             |
| `@copypaste/host/api`             | `createAppVersion`, `createLiveSync`: GET routes that read nothing from the request              |
| `@copypaste/host/app-files`       | `serveAppFile`: the manifest, download and share workers and icons; `APP_FILES`, `MANIFEST_PATH` |
| `@copypaste/host/instrumentation` | `redactSpans`, an exporter a tracing SDK sends spans through, with no URL but its origin         |
| `@copypaste/host/tracing`         | `startConfiguredTracing`: registers OpenTelemetry's SDK on the settings, spans redacted          |
| `@copypaste/host/log`             | The log events and request IDs                                                                   |
| `@copypaste/host/privacy`         | `reportedPath`, `reportedUrl`: a page's URL with no clip name or key, for a tracker              |
| `@copypaste/host/release`         | `RELEASE`, `RELEASE_TAG`: the release this code is at (`0.1.0`), and its tag (`v0.1.0`)          |
| `@copypaste/host/testing`         | `describeProxy`; `shellConfig`, `testLog` and `pngSize` for a host's tests                       |

## Notes

- Reads no environment except `NODE_ENV`.
