// `pnpm stack:up|stack:down|stack:env <setup>`: runs a local stack in Docker (local-stack.mts).
// `node stack.mts types` prints the types of the Supabase stack's schema, and `schema` its
// current definition as SQL (both `pnpm db:types`).
// `up` makes the stack's secrets on its first start, starts its services, waits for them, and
// brings its database to the migrations through `pnpm db:migrate`, as a host does (on the
// standalone one, then the app's login and the files bucket). `down` stops it (`--volumes` also
// deletes its data); `env` prints the app's settings on it, for apps/host-next/.env.local, or
// with `--realtime` (standalone only) our realtime server's, for apps/realtime-node/.env.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { DEFAULT_REALTIME_PORT } from "@copypaste/protocol/wire";
import {
  appEnv,
  stableSchemaDump,
  composeFile,
  composeProject,
  FILES_BUCKET,
  isStackSetup,
  localStack,
  realtimeEnv,
  secretsFile,
  STACK_PORTS,
  STACK_SETUPS,
  stackSecrets,
  type StackSetup,
} from "./local-stack.mts";
import { newSecrets, writeSecretsFile } from "./secrets.mts";

/** Where `pnpm realtime` listens by default, for `env` on the standalone stack. */
const REALTIME_URL = `ws://localhost:${DEFAULT_REALTIME_PORT}`;

/** Makes the stack's secrets if it has none. */
function ensureSecrets(setup: StackSetup): Record<string, string> {
  if (!existsSync(secretsFile(setup))) writeSecretsFile(secretsFile(setup), newSecrets(setup));
  return stackSecrets(setup);
}

function compose(setup: StackSetup, args: string[], input?: string): string {
  const base = ["compose", "-p", composeProject(setup), "-f", composeFile(setup).pathname];
  const env = existsSync(secretsFile(setup)) ? ["--env-file", secretsFile(setup).pathname] : [];
  return execFileSync("docker", [...base, ...env, ...args], {
    encoding: "utf8",
    input,
    stdio: [input === undefined ? "inherit" : "pipe", "pipe", "inherit"],
  });
}

/** psql in the Supabase stack's database container, as `postgres`, the role migrations run as. */
const psql = (sql: string) =>
  compose("supabase", [
    "exec",
    "-T",
    "db",
    "psql",
    "-U",
    "postgres",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-tAc",
    sql,
  ]).trim();

/** The Supabase stack's services the migrations need: all but PostgREST and the gateway to it. */
const BEFORE_MIGRATIONS = ["db", "auth", "realtime", "storage", "meta"];

/** Brings the stack's database to the migrations as a host does: `db:migrate`, as `postgres`. */
function migrate(setup: StackSetup): void {
  execFileSync("pnpm", ["--filter", "host-next", "db:migrate"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: localStack(setup).adminDbUrl },
  });
}

/** Migrates the Supabase stack's database; PostgREST then reads the schema the migrations made. */
function migrateSupabase(): void {
  migrate("supabase");
  psql("notify pgrst, 'reload schema'");
}

/** Migrates the standalone database, then makes the app's login and the files bucket. */
function prepareStandalone(secrets: Record<string, string>): void {
  migrate("standalone");
  const here = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
  compose(
    "standalone",
    ["exec", "-T", "db", "psql", "-U", "postgres", "-d", "copypaste", "-q"].concat([
      "-v",
      `app_password=${secrets.APP_DB_PASSWORD ?? ""}`,
      "-f",
      "-",
    ]),
    here("./app-login.sql"),
  );
  compose(
    "standalone",
    ["exec", "-T", "s3", "sh", "-s", "--", "localhost:9333", FILES_BUCKET],
    here("./files-bucket.sh"),
  );
}

/** The TypeScript types postgres-meta generates for the app's schema (`DB_SCHEMA`). */
async function databaseTypes(): Promise<string> {
  const meta = `http://127.0.0.1:${STACK_PORTS.supabase.meta}`;
  const response = await fetch(`${meta}/generators/typescript?included_schemas=copypaste`).catch(
    () => {
      throw new Error("The supabase stack isn't running: start it with `pnpm stack:up supabase`.");
    },
  );
  if (!response.ok) throw new Error(`postgres-meta answered ${response.status}`);
  return response.text();
}

/** The app's schema as the migrations left it, by the Supabase stack's pg_dump. */
function schemaDefinition(): string {
  const dump = compose("supabase", [
    "exec",
    "-T",
    "db",
    "pg_dump",
    "-U",
    "postgres",
    "-d",
    "postgres",
    "--schema-only",
    "--schema=copypaste",
    "--no-owner",
    "--restrict-key=copypaste",
  ]);
  return stableSchemaDump(dump);
}

const [command, setup = "", ...flags] = process.argv.slice(2);
/** What `pnpm db:types` prints of the Supabase stack's schema, by command. */
const PRINTS = new Map<string, () => string | Promise<string>>([
  ["types", databaseTypes],
  ["schema", schemaDefinition],
]);
const print = PRINTS.get(String(command));
if (print) {
  process.stdout.write(await print());
  process.exit(0);
}
if (!isStackSetup(setup) || !["up", "down", "env"].includes(command ?? "")) {
  process.stderr.write(
    `Usage: pnpm stack:up|stack:down|stack:env <${STACK_SETUPS.join("|")}> [--volumes|--realtime]\n`,
  );
  process.exit(1);
}

if (command === "up") {
  const secrets = ensureSecrets(setup);
  if (setup === "supabase") {
    // PostgREST is ready only once the app's schema is there, which the migrations make on what
    // Supabase's own services make at their start.
    compose(setup, ["up", "--detach", "--wait", "--no-deps", ...BEFORE_MIGRATIONS]);
    migrateSupabase();
    compose(setup, ["up", "--detach", "--wait"]);
  } else {
    compose(setup, ["up", "--detach", "--wait"]);
    prepareStandalone(secrets);
  }
  process.stdout.write(`The ${setup} stack is up. Its app settings: pnpm stack:env ${setup}\n`);
} else if (command === "down") {
  compose(setup, ["down", ...(flags.includes("--volumes") ? ["--volumes"] : [])]);
} else {
  const realtime =
    setup === "standalone"
      ? { url: REALTIME_URL, serverSecret: stackSecrets(setup).REALTIME_SERVER_SECRET ?? "" }
      : null;
  const forRealtime = flags.includes("--realtime");
  if (forRealtime && realtime === null) {
    process.stderr.write("Only the standalone stack runs our realtime server.\n");
    process.exit(1);
  }
  const env =
    forRealtime && realtime !== null
      ? realtimeEnv(localStack(setup), realtime)
      : appEnv(localStack(setup), realtime);
  process.stdout.write(
    `${Object.entries(env)
      .map(([name, value]) => `${name}=${value}`)
      .join("\n")}\n`,
  );
}
