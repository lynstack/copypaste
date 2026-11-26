import { postgresDb } from "@lynstack/copypaste/db/postgres";
import { postgrestDb } from "@lynstack/copypaste/db/postgrest";
import { copypasteRealtimeServer } from "@lynstack/copypaste/realtime/copypaste/server";
import { supabaseRealtimeServer } from "@lynstack/copypaste/realtime/supabase/server";
import { createS3Driver } from "@lynstack/copypaste/storage/s3";
import { expect, it } from "vitest";
import { INSTALLED_DRIVERS } from "./drivers";

it.each([
  ["database", "postgrest", INSTALLED_DRIVERS.db.postgrest, postgrestDb],
  ["database", "postgres", INSTALLED_DRIVERS.db.postgres, postgresDb],
  ["realtime server", "supabase", INSTALLED_DRIVERS.realtime.supabase, supabaseRealtimeServer],
  ["realtime server", "copypaste", INSTALLED_DRIVERS.realtime.copypaste, copypasteRealtimeServer],
  ["file store", "s3", INSTALLED_DRIVERS.storage.s3, createS3Driver],
])("loads the %s driver %s from its own subpath", async (_, __, load, factory) => {
  expect(await load?.()).toBe(factory);
});
