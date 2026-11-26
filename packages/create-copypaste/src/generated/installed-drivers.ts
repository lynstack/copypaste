import type { DbDriverName, StorageDriverName } from "@copypaste/config/define";
import type { RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import type { HostSelection } from "../selection.ts";

/** A driver's loader as a host lists it: an `import()` of the subpath that exports it. */
type Loader = { subpath: string; name: string };

const DB_LOADERS: Record<DbDriverName, Loader> = {
  postgrest: { subpath: "db/postgrest", name: "postgrestDb" },
  postgres: { subpath: "db/postgres", name: "postgresDb" },
};

const STORAGE_LOADERS: Record<StorageDriverName, Loader> = {
  s3: { subpath: "storage/s3", name: "createS3Driver" },
};

const REALTIME_SERVER_LOADERS: Record<RealtimeDriverName, Loader> = {
  supabase: { subpath: "realtime/supabase/server", name: "supabaseRealtimeServer" },
  copypaste: { subpath: "realtime/copypaste/server", name: "copypasteRealtimeServer" },
};

const REALTIME_CLIENT_LOADERS: Record<RealtimeDriverName, Loader> = {
  supabase: { subpath: "realtime/supabase/client", name: "supabaseRealtimeClient" },
  copypaste: { subpath: "realtime/copypaste/client", name: "copypasteRealtimeClient" },
};

/** `name: loader` for each of `names`, indented by `indent` spaces, kept within 100 columns. */
function loaderEntries<N extends string>(
  names: readonly N[],
  loaders: Record<N, Loader>,
  indent: number,
): string {
  const pad = " ".repeat(indent);
  return names
    .map((name) => {
      const { subpath, name: exported } = loaders[name];
      const load = `(await import("@lynstack/copypaste/${subpath}")).${exported},`;
      const oneLine = `${pad}${name}: async () => ${load}`;
      return oneLine.length <= 100 ? oneLine : `${pad}${name}: async () =>\n${pad}  ${load}`;
    })
    .join("\n");
}

/** server/drivers.ts: the drivers the host installs, each loaded once its setting picks it. */
export function driversFile(selection: HostSelection): string {
  return `import "server-only";
import { createDrivers, type InstalledDrivers } from "@lynstack/copypaste/config/drivers";
import config from "@/copypaste.config";

/**
 * The drivers this host installs: DB_DRIVER, STORAGE_DRIVER and NEXT_PUBLIC_REALTIME_DRIVER
 * pick one of each. Each loads only once chosen.
 */
export const INSTALLED_DRIVERS: InstalledDrivers = {
  db: {
${loaderEntries(selection.db, DB_LOADERS, 4)}
  },
  storage: {
${loaderEntries(selection.storage, STORAGE_LOADERS, 4)}
  },
  realtime: {
${loaderEntries(selection.realtime, REALTIME_SERVER_LOADERS, 4)}
  },
};

/** The database, file store and realtime server this host's settings choose. */
export const drivers = createDrivers(config, INSTALLED_DRIVERS);
`;
}

/** ui/realtime-clients.tsx: the browser's transports, of the realtime drivers the host installs. */
export function realtimeClientsFile(selection: HostSelection): string {
  return `"use client";

import {
  createRealtimeClients,
  type InstalledRealtimeClients,
} from "@lynstack/copypaste/react/realtime-clients";

/**
 * The transports of the realtime servers this host installs, as NEXT_PUBLIC_REALTIME_DRIVER
 * picks. The browser downloads only the one chosen.
 */
export const INSTALLED_CLIENTS: InstalledRealtimeClients = {
${loaderEntries(selection.realtime, REALTIME_CLIENT_LOADERS, 2)}
};

/** Gives the pages \`INSTALLED_CLIENTS\`, rendered by the root layout. */
export const RealtimeClients = createRealtimeClients(INSTALLED_CLIENTS);
`;
}
