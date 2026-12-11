# Run the realtime server

This page is for an operator whose site carries live sync on our own server
(`NEXT_PUBLIC_REALTIME_DRIVER=copypaste`) rather than on Supabase's Realtime. It says when to, and
how to run, protect and update the server. [Self-hosting](self-hosting.md) runs it already.

## When to run it

- The site's database is a plain Postgres, with no Supabase project to carry live sync.
- The site is public and on a small Supabase plan. Supabase's Realtime counts against the same
  organization's quotas as the database, so a flood of one can stop the other. Our server keeps the
  two apart, and can hold each address to an amount a day.

A site without live sync needs neither: its pages still save and load
([Without live sync](../architecture/live-sync.md#without-live-sync)).

## Run it

1. Generate the project with `--realtime copypaste`. Its `realtime/` folder holds the server's
   `compose.yml` and `.env.example`.
2. Make the secret the two servers share, `REALTIME_SERVER_SECRET`: `openssl rand -base64 32`. Copy
   `realtime/.env.example` to `realtime/.env` and fill it in, with that secret and the public half of
   the app's `REALTIME_SIGNING_KEY` (the same JSON without `"d"`).
   [Configuration](../configuration.md#our-realtime-server) lists every setting.
3. Start `ghcr.io/lynstack/copypaste-realtime-node:<version>`, the version of `@lynstack/copypaste`
   your project installs: `docker compose up --detach` in `realtime/`, or any host that keeps a
   container running, as [on Fly.io](#on-flyio).
4. Give it an HTTPS origin ([Behind your proxy](#behind-your-proxy)).
5. On the app, set `NEXT_PUBLIC_REALTIME_DRIVER=copypaste`, `NEXT_PUBLIC_REALTIME_URL` to that origin as
   `wss://…`, and the same `REALTIME_SERVER_SECRET`, beside `REALTIME_SIGNING_KEY` and
   `REALTIME_TOPIC_SECRET` ([Live sync](../configuration.md#live-sync)). Then build the app again.

**Run one instance, and keep it running.** Its channels live in memory: devices on two instances never
hear each other, each instance counts a day's amounts of its own, and a host that puts an idle
container to sleep drops live sync with it.

## Behind your proxy

The server speaks plain HTTP and websockets on port 27101. The proxy in front of it gives it HTTPS,
keeps `/broadcast` from outside when the app reaches the server another way
(`REALTIME_INTERNAL_URL`), and limits how many connections each address opens a minute
([Rate limit](../limits.md#rate-limit)). With Caddy:

```
realtime.example.com {
	respond /broadcast 404
	reverse_proxy 127.0.0.1:27101
}
```

Caddy passes websockets as they are. nginx needs telling, and so does a limit on new connections:

```nginx
limit_req_zone $binary_remote_addr zone=realtime:10m rate=60r/m;

server {
  # listen, server_name and the certificate, as for any site
  location = /broadcast {
    return 404;
  }
  location / {
    limit_req zone=realtime burst=30 nodelay;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header X-Real-IP $remote_addr;
    proxy_pass http://127.0.0.1:27101;
  }
}
```

For Caddy's limit, add the `rate_limit` block of [Rate limit](../limits.md#rate-limit), its `match`
left out.

An app that runs elsewhere, as on Vercel, posts to `/broadcast` through the proxy: let it through,
outside the limit. The endpoint takes nothing without `REALTIME_SERVER_SECRET`.

Where the host bills for bandwidth, set the server's daily amounts, and the header your proxy writes
each client's address in ([What live sync may send in a
day](../limits.md#what-live-sync-may-send-in-a-day)).

## On Fly.io

With this `fly.toml`:

```toml
app = "my-paste-realtime"
primary_region = "sin"

[build]
image = "ghcr.io/lynstack/copypaste-realtime-node:<version>"

[env]
CLIENT_ADDRESS_HEADER = "fly-client-ip"
REALTIME_ADDRESS_MAX_CONNECTIONS = "30"
REALTIME_ADDRESS_DAILY_MB = "300"
REALTIME_DAILY_MB = "2000"

[http_service]
internal_port = 27101
force_https = true
auto_stop_machines = "off"

[http_service.concurrency]
type = "connections"
soft_limit = 2000

[[http_service.checks]]
path = "/health"
interval = "30s"
timeout = "5s"

[[vm]]
size = "shared-cpu-1x"
memory = "256mb"
```

`REALTIME_PUBLIC_KEY` and `REALTIME_SERVER_SECRET` go in with `fly secrets set`. Deploy with
`fly deploy --ha=false`: by default Fly.io starts a spare machine.

## Update

Raise the image to the version of `@lynstack/copypaste` each time the app moves to it, the app first.
`GET /health` responds 200 while the server runs, and its `realtime_stats` log line says what it holds
and refuses ([Operations](../operations.md#logs)).
