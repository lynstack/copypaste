# @copypaste/client

How a client talks to a CopyPaste server: the HTTP API client, the outbox that retries writes until
the server responds to them for good, encryption of clip content, and what a live-sync transport implements.
Used by the web pages and the CLI. Runs in a browser and in Node.

> Internal to the CopyPaste monorepo: `private`, not published to npm on its own.
> `@lynstack/copypaste` and `@lynstack/copypaste-cli` build it in.

## Usage

Call the API:

```ts
import { createClipApi, fetchUpload } from "@copypaste/client/api";

const api = createClipApi({
  url: (path) => `https://copy.example${path}`,
  ownerTokens, // where this device keeps the owner token of each clip it made
  upload: fetchUpload, // the default; a browser may pass one that reports progress
});
const { clip } = await api.get("my-clip");
```

A failed call throws `ApiError`. It carries no user-facing words: its `failure`, `status` and
`code` let each interface word it in its own language.

Live sync's transports, which implement `RealtimeTransport` (`@copypaste/client/realtime`), are
in [`@copypaste/realtime`](../realtime).

## Exports

| Import                                 | Contents                                                                                                                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@copypaste/client/api`                | `createClipApi`, `ApiError`, upload helpers                                                                                                                                      |
| `@copypaste/client/outbox`             | `sendUntilAnswered` and `Outbox`: retry a write until the server responds for good                                                                                               |
| `@copypaste/client/sealing`            | `createSealing`: encrypt and decrypt a clip's text, doc and files; `createClipKeys`: a clip key, its slots and its files' keys; `keyedClipRequester`, `clipKeyLockOf`, `HeldKey` |
| `@copypaste/client/http`               | Retry helpers: backoff, transient statuses, `Retry-After`                                                                                                                        |
| `@copypaste/client/realtime`           | The `RealtimeTransport` interface, reconnect waits, the shown-tab check                                                                                                          |
| `@copypaste/client/live-sync-settings` | Works out live-sync settings from a host's public values                                                                                                                         |
| `@copypaste/client/client-config`      | `ClientConfig`: what a host gives its pages, its base path and live sync                                                                                                         |

## Notes

- Never reads the environment: the caller passes every setting.
- No root import: import each group by its own path.
- `live-sync-settings` is a group apart from `realtime`: a server (the CSP, `GET /api/live-sync`)
  reads it, and loads nothing a transport uses.

## See also

- [Concurrency](../../docs/architecture/concurrency.md) (the outbox and `Idempotency-Key`)
- [Live sync](../../docs/architecture/live-sync.md)
- [`@lynstack/copypaste-cli`](../cli), built on this package
