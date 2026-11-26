// `db:migrate`: applies the migrations not yet applied to the database DATABASE_URL names: a
// Supabase project's (its direct connection, as `postgres`) or a plain Postgres's (as a
// superuser, since the first makes the roles the schema grants to).
import { migrateDatabase } from "@lynstack/copypaste/db/migrations";
import config from "../copypaste.config.ts";

let url: string;
try {
  url = config.postgresUrl();
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)} (.env.example)\n`,
  );
  process.exit(1);
}

try {
  await migrateDatabase(url);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
