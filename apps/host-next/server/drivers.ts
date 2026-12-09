import "server-only";
import { createDrivers, type InstalledDrivers } from "@lynstack/copypaste/config/drivers";
import config from "@/copypaste.config";

/**
 * The drivers this host installs: DB_DRIVER, STORAGE_DRIVER and NEXT_PUBLIC_REALTIME_DRIVER
 * pick one of each (none of storage's: the site takes no files; none of realtime's: the host
 * runs without live sync). Each loads only once chosen.
 */
export const INSTALLED_DRIVERS: InstalledDrivers = {
  db: {
    postgrest: async () => (await import("@lynstack/copypaste/db/postgrest")).postgrestDb,
    postgres: async () => (await import("@lynstack/copypaste/db/postgres")).postgresDb,
  },
  storage: {
    s3: async () => (await import("@lynstack/copypaste/storage/s3")).createS3Driver,
  },
  realtime: {
    supabase: async () =>
      (await import("@lynstack/copypaste/realtime/supabase/server")).supabaseRealtimeServer,
    copypaste: async () =>
      (await import("@lynstack/copypaste/realtime/copypaste/server")).copypasteRealtimeServer,
  },
};

/** The database, file store and realtime server this host's settings choose. */
export const drivers = createDrivers(config, INSTALLED_DRIVERS);
