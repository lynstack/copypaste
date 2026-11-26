# @copypaste/config

Where each setting comes from and how it is read. A host names every setting once, in a config file
(`apps/host-next/copypaste.config.ts`, `apps/realtime-node/realtime.config.ts`). This is the only
package that reads the environment.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { defineCopypasteConfig, env, firstSet, fixed } from "@copypaste/config/define";

export default defineCopypasteConfig({
  basePath: env("COPYPASTE_BASE_PATH"),
  site: { url: firstSet(env("SITE_URL"), fixed("http://localhost:27100")), deploymentId: … },
  db: { driver: env("DB_DRIVER"), postgres: { url: env("DATABASE_URL") } },
  …
});
```

A server then makes the drivers those settings choose, of those it installs. It lists each by
the name `DB_DRIVER`, `STORAGE_DRIVER` or `NEXT_PUBLIC_REALTIME_DRIVER` gives it, as a loader
the package calls only once that one is chosen, so it installs and loads only those it lists:

```ts
import { createDrivers, serverDeps } from "@copypaste/config/drivers";

const drivers = createDrivers(config, {
  db: { postgres: async () => (await import("@copypaste/db/postgres")).postgresDb },
  storage: { s3: async () => (await import("@copypaste/storage/s3")).createS3Driver },
  realtime: {
    copypaste: async () =>
      (await import("@copypaste/realtime/copypaste/server")).copypasteRealtimeServer,
  },
});
const deps = { ...serverDeps(config, drivers), log, after };
```

A driver the settings choose that the list leaves out fails where it is first asked for, naming
the setting and the drivers listed. List them in a server-only file: `copypaste.config.ts` is
loaded in the browser too.

## Exports

| Import                        | Contents                                                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `@copypaste/config/define`    | `defineCopypasteConfig`, `defineRealtimeConfig`, and the sources: `env`, `firstSet`, `fixed`                                           |
| `@copypaste/config/drivers`   | `createDrivers` (database, file store, realtime server), and `serverDeps` for `@copypaste/server`                                      |
| `@copypaste/config/variables` | Every variable a host may read, its `.env.example` comment and the hosts that read it: `envExample(choices)`, `readAtBuildOf(choices)` |

## Notes

- **Errors name the variable**: `Missing DATABASE_URL`, `S3_BUCKET must be 3 to 63 lowercase
letters, …`. Other packages state only the rule of a value; the host's file names the variable.
- **Read on demand, never at import.** A route runs without a setting it never reaches, and a test
  can stub one with `vi.stubEnv`.
- **Some settings are fixed at build**: the base path, the site's URL and live sync's public
  settings. `writtenAtBuild()` gives them as Next.js's `compiler` option takes them: all into the
  server's code (`defineServer`), the base path alone into the browser's (`define`), since script
  files may load without the site password. Every later read takes that value. None is a secret.
- **Framework-free.** `./define` loads no driver and no `server-only`, so `next.config.ts` and
  browser code may import it. `./drivers` is for servers.

## See also

- [Configuration](../../docs/configuration.md): every variable
- [File storage](../../docs/file-storage.md#writing-a-driver): adding a driver
