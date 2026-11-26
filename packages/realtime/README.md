# @copypaste/realtime

Each realtime server's driver, in two halves: the browser's transport (`client`, a
`RealtimeTransport` of `@copypaste/client/realtime`), which the page and the CLI connect with,
and the server's side (`server`, a `RealtimeDriver` of `@copypaste/server/live-sync`), which the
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

- `@supabase/realtime-js` runs with `patches/@supabase__phoenix@0.4.5.patch` applied, which a
  package installed from npm would not get: the published packages build it in
  (`@copypaste/tsdown-config`).
- Never reads the environment: the caller passes every setting.

## See also

- [Live sync](../../docs/architecture/live-sync.md)
