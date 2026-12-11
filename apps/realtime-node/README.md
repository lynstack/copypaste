# realtime-node

CopyPaste's own live-sync server: one small Node process built on `ws`. Use it to run CopyPaste
without Supabase Realtime, by setting `NEXT_PUBLIC_REALTIME_DRIVER=copypaste` in the app.

> Internal to the CopyPaste monorepo: `private`, not published to npm. It ships as a Docker
> image, `ghcr.io/lynstack/copypaste-realtime-node`, built from `apps/realtime-node/Dockerfile`
> ([Releasing](../../docs/releasing.md#make-a-release) says how it is published).

## Usage

```sh
# The app's server secret and its signing key's public half, for the standalone stack:
pnpm --silent stack:env standalone --realtime > apps/realtime-node/.env
pnpm realtime                                      # from the repository root
```

It listens on `PORT` (default 27101).

The image runs the same server, on an env file holding the two required settings below:

```sh
docker run --env-file realtime.env --publish 27101:27101 \
  ghcr.io/lynstack/copypaste-realtime-node:<version>
```

`<version>` is the version of `@lynstack/copypaste` the image goes with. `GET /health` returns
200 while it runs.

## Settings

Every setting and the variable it comes from is in `realtime.config.ts`.

| Variable                                       | Required | Value                                                               |
| ---------------------------------------------- | -------- | ------------------------------------------------------------------- |
| `REALTIME_PUBLIC_KEY`                          | Yes      | The public half of the app's signing key: its JWK without `d`.      |
| `REALTIME_SERVER_SECRET`                       | Yes      | The app's secret for posting announcements (32+ random characters). |
| `REALTIME_MAX_CONNECTIONS`                     | No       | The connections it holds at once. Default 2000.                     |
| `REALTIME_MAX_CHANNEL_MEMBERS`                 | No       | The connections it lets on one channel. Default 200.                |
| `CLIENT_ADDRESS_HEADER`                        | No       | The header its proxy writes each client's address in.               |
| `REALTIME_ADDRESS_MAX_CONNECTIONS`             | No       | The connections one address may hold. No limit by default.          |
| `REALTIME_ADDRESS_DAILY_MB`                    | No       | The MB sent a day on one address's account. No limit by default.    |
| `REALTIME_DAILY_MB`                            | No       | The MB it sends a day in all. No limit by default.                  |
| `PORT`                                         | No       | Port to listen on. Default 27101.                                   |
| `LOG_LEVEL`, `LOG_FORMAT`, `OTEL_SERVICE_NAME` | No       | As the app's. Service name defaults to `copypaste-realtime-node`.   |

## Notes

- Channels and presence live in memory, so it runs as **one instance**.
- It speaks the wire protocol in [`@copypaste/protocol`](../../packages/protocol) and admits
  tokens on the same rules as Supabase's Realtime policies.
- It bounds what each connection sends (`MAX_FRAME_BYTES`, `FRAME_BUDGET`, `MAX_PRESENCE_BYTES`),
  how many share a channel and how many it holds in all, and drops a connection that stops
  reading ([What our server holds](../../docs/architecture/live-sync.md#what-our-server-holds)).
  With its address and day limits set, it also bounds what each client address, and all of them,
  hold and send ([What live sync may send in a
  day](../../docs/limits.md#what-live-sync-may-send-in-a-day)). It doesn't limit how fast a
  client opens connections: put it behind a reverse proxy that does, as the app's
  ([Limits and abuse](../../docs/limits.md#rate-limit)).

## See also

- [Live sync](../../docs/architecture/live-sync.md)
- [Run the realtime server](../../docs/deploy/realtime-server.md)
- [Self-hosting](../../docs/deploy/self-hosting.md)
