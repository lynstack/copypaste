# Docker stacks

The services CopyPaste runs on, in Docker: local stacks for development and tests, and the
Compose file for self-hosting the whole app. No Supabase CLI needed.

> Internal to the CopyPaste monorepo (`@copypaste/local-stack`, `private`).

## Local stacks

```sh
pnpm stack:up supabase      # Supabase's own services
pnpm stack:up standalone    # plain Postgres and an S3 store (SeaweedFS)
pnpm stack:env supabase     # print the app's settings for that stack
pnpm stack:down supabase    # stop it; add --volumes to delete its data
```

On first start, `up` generates the secrets (in `.local/`, never committed) and applies the
migrations.

| File             | Stack                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `supabase.yml`   | Supabase: Postgres, Auth, PostgREST, Realtime, Storage, pg-meta and an API gateway (nginx) |
| `standalone.yml` | Plain Postgres and SeaweedFS                                                               |

## Self-hosting

`selfhost.yml` runs the whole app on one host: Postgres, SeaweedFS, the realtime server, the app,
its cleanup, and Caddy in front.

```sh
pnpm selfhost:init paste.example.com   # write settings and secrets to .local/selfhost.env
pnpm selfhost:up                       # build, migrate and start
pnpm selfhost:down                     # stop
```

## See also

- [Self-hosting](../../docs/deploy/self-hosting.md)
- [Development](../../docs/development.md)
