# @copypaste/realtime

Each realtime server's driver, in two halves: the browser's transport (`client`, a
`RealtimeTransport` of `@copypaste/client/realtime`), which the page and the CLI connect with,
and the server's side (`server`, a `RealtimeDriver` of `@copypaste/protocol/realtime-drivers`), which the
API announces through. Two servers: Supabase Realtime (`supabase`) and CopyPaste's own
(`copypaste`, `apps/realtime-node`).

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { copypasteRealtimeClient } from "@copypaste/realtime/copypaste/client";

const connect = copypasteRealtimeClient.configure({ url: "wss://realtime.example.com" });
const connection = await connect(async () => token);
```

`supabaseRealtimeClient` (`@copypaste/realtime/supabase/client`) does the same over Supabase
Realtime, given `{ url, publishableKey }`. It loads `@supabase/realtime-js` only when it connects or
preloads.

## Exports

| Import                                 | Contents                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| `@copypaste/realtime/supabase/client`  | `supabaseRealtimeClient`: the browser's side of Supabase Realtime            |
| `@copypaste/realtime/supabase/server`  | `supabaseRealtimeServer`: the server's announcements                         |
| `@copypaste/realtime/copypaste/client` | `copypasteRealtimeClient`: the browser's side of CopyPaste's realtime server |
| `@copypaste/realtime/copypaste/server` | `copypasteRealtimeServer`: the server's announcements                        |
| `@copypaste/realtime/live-sync`        | Connects with the transport any site names (the CLI's)                       |

## Notes

- `@supabase/realtime-js` runs with a patch applied ([Patched dependency](#patched-dependency)).
- Never reads the environment: the caller passes every setting.

## Patched dependency

`pnpm-workspace.yaml` patches `@supabase/phoenix` 0.4.5, which `@supabase/realtime-js` imports,
with `patches/@supabase__phoenix@0.4.5.patch`.

- **The problem.** Edge closes the socket of a sleeping tab (after 15 minutes in the background by
  default) as the tab wakes. The close event usually reaches the page after the reconnect that
  showing the tab starts. Unpatched, `@supabase/phoenix` 0.4.5 then leaves the channels believing
  they are joined, so they never join the new socket. A late close can also disarm the new socket's
  own close handler.
- **The patch.** It is adapted from phoenix 1.8.17. When a socket is torn down before its close is
  heard, the patch errors that socket's channels and ignores that socket's close afterwards. It
  clears the socket's heartbeat timers at teardown instead. `src/supabase/client-wake.test.ts`
  keeps each of these.
- **Published packages.** A patch applies only in this workspace, and a package installed from npm
  would not get it. So `@lynstack/copypaste` and the CLI build realtime-js and the patched phoenix
  in (`BUILT_IN_NPM` in `@copypaste/tsdown-config`), and their tests check they did.
- **Upkeep.** A version bump leaves the patch unused, which pnpm refuses. Check then whether the
  release fixes this, and drop or port the patch.

## See also

- [Live sync](../../docs/architecture/live-sync.md)
