# @copypaste/realtime-conformance

What every realtime server speaking the `copypaste` protocol must do, as a Vitest suite that
reaches the server from outside, over its websocket and HTTP alone: which channels a token
admits (`TOPIC_CASES`, which Supabase's policies run too), what a channel's members hear,
presence, heartbeats, tokens and their expiry, frames that aren't the protocol's, what one
connection may send (`FRAME_BUDGET`, `MAX_PRESENCE_BYTES`), and the announcement and health
endpoints. A server in any language passes it or isn't one.

> Internal to the CopyPaste monorepo: `private`, not published to npm.

## Exports

| Import                                  | Contents                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@copypaste/realtime-conformance/suite` | `describeRealtimeServer({ name, start })`, the suite on the server `start` runs; `newServerSecrets()`, the signing key and server secret of a run |

## Running it

- **In process**, beside a server's own tests: `apps/realtime-node/src/conformance.test.ts`
  starts the Node server on a free port.
- **Against a running server**, any language, any host:

  ```sh
  pnpm --silent --filter @copypaste/realtime-conformance secrets > realtime.env  # start it on these
  REALTIME_URL=ws://127.0.0.1:27101 \
    REALTIME_SIGNING_KEY='…' REALTIME_SERVER_SECRET='…' pnpm test:realtime-conformance
  ```

  The server reads `REALTIME_PUBLIC_KEY` and `REALTIME_SERVER_SECRET` from those lines; the suite
  signs its tokens with `REALTIME_SIGNING_KEY`, the private half. The suite posts
  announcements to `REALTIME_URL`'s origin over http(s); set `REALTIME_HTTP_ORIGIN` when the
  server takes them at another origin. CI runs it this way against the image `apps/realtime-node/Dockerfile` builds.

Tests share the server, each on clips of its own, so they pass in any order.

The tests rely on a server sending in order. `@copypaste/protocol/wire` states the two rules,
beside `CLOSE_CODES`:

- a server handles one connection's frames in order;
- an announcement reaches each member after what was sent to it before.

What a server does beyond the protocol is for its own tests to check: its logs, its ping
interval, how much it queues for a slow reader, how many connections it holds, how many of
them on one channel, and what it holds each client address to.
