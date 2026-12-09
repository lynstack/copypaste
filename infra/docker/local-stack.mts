// The local stacks `pnpm stack:up` runs in Docker, for development, `pnpm test:db` and the
// end-to-end tests: Supabase's own services, or the standalone setup's (plain Postgres and an
// S3 store). Each keeps its secrets, made on its first start and never committed, in
// `.local/<setup>.env` beside this file; the tests read where to reach a stack from there.
import { existsSync, readFileSync } from "node:fs";
import { publicJwkOf } from "@copypaste/protocol/settings";

/** The setups a stack can run: what a deployment of the app can stand on. */
export const STACK_SETUPS = ["supabase", "standalone"] as const;
export type StackSetup = (typeof STACK_SETUPS)[number];

export function isStackSetup(name: string): name is StackSetup {
  return (STACK_SETUPS as readonly string[]).includes(name);
}

/** The host ports each stack listens on (docs/development.md, "Ports"). */
export const STACK_PORTS = {
  supabase: { api: 27110, db: 27111, meta: 27112, rest: 27113 },
  standalone: { db: 27120, s3: 27121 },
} as const satisfies Record<StackSetup, Record<string, number>>;

/** The bucket files go to on either stack; on Supabase's, the schema's own. */
export const FILES_BUCKET = "clip-files";

/** The S3 region the stores serve: Supabase Storage's `REGION`, any for SeaweedFS. */
export const S3_REGION = "local";

/** Where a stack's secrets live, made by `pnpm stack:up` on its first start. */
export const secretsFile = (setup: StackSetup) => new URL(`./.local/${setup}.env`, import.meta.url);

/** The Compose file a stack's services are in. */
export const composeFile = (setup: StackSetup) => new URL(`./${setup}.yml`, import.meta.url);

/** The Compose project a stack runs as, so the two can run side by side. */
export const composeProject = (setup: StackSetup) => `copypaste-${setup}`;

/** A stack's secrets, as `pnpm stack:up` wrote them; throws, saying how to start it, if none. */
export function stackSecrets(setup: StackSetup): Record<string, string> {
  const file = secretsFile(setup);
  if (!existsSync(file)) {
    throw new Error(`The ${setup} stack has never run: start it with \`pnpm stack:up ${setup}\`.`);
  }
  return readEnvFile(file);
}

/** The `NAME=value` lines of an env file `writeSecretsFile` wrote, by name. */
export function readEnvFile(file: URL): Record<string, string> {
  return Object.fromEntries(
    readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.includes("="))
      .map((line) => {
        const at = line.indexOf("=");
        return [line.slice(0, at), line.slice(at + 1)];
      }),
  );
}

/** What reaches a running stack from the host: its database (as a superuser) and S3 store. */
export type LocalStack = {
  setup: StackSetup;
  /** A superuser's URL: tests make and drop what they need. */
  adminDbUrl: string;
  s3: { endpoint: string; accessKeyId: string; secretAccessKey: string };
  /** The ES256 private JWK the app signs live-sync tokens with, as JSON. */
  signingKey: string;
  /**
   * Supabase's API and the keys a project gives, its publishable and secret keys; and, past its
   * gateway, `restUrl`, PostgREST itself, with `serviceRoleJwt`, the JWT the gateway hands it for
   * the secret key: as a PostgREST of one's own is reached. Null on the standalone stack.
   */
  supabase: {
    url: string;
    publishableKey: string;
    secretKey: string;
    restUrl: string;
    serviceRoleJwt: string;
  } | null;
  /** The app's own database login, granted service_role; null on Supabase's stack. */
  appDbUrl: string | null;
};

export function localStack(setup: StackSetup): LocalStack {
  const secrets = stackSecrets(setup);
  const read = (name: string) => {
    const value = secrets[name];
    if (!value) throw new Error(`${secretsFile(setup).pathname} lacks ${name}`);
    return value;
  };
  const s3 = {
    accessKeyId: read("S3_ACCESS_KEY_ID"),
    secretAccessKey: read("S3_SECRET_ACCESS_KEY"),
  };
  if (setup === "supabase") {
    const ports = STACK_PORTS.supabase;
    const api = `http://127.0.0.1:${ports.api}`;
    return {
      setup,
      adminDbUrl: `postgresql://postgres:${read("POSTGRES_PASSWORD")}@127.0.0.1:${ports.db}/postgres`,
      s3: { endpoint: `${api}/storage/v1/s3`, ...s3 },
      signingKey: read("REALTIME_SIGNING_KEY"),
      supabase: {
        url: api,
        publishableKey: read("SUPABASE_PUBLISHABLE_KEY"),
        secretKey: read("SUPABASE_SECRET_KEY"),
        restUrl: `http://127.0.0.1:${ports.rest}`,
        serviceRoleJwt: read("SERVICE_ROLE_JWT"),
      },
      appDbUrl: null,
    };
  }
  const ports = STACK_PORTS.standalone;
  const db = `127.0.0.1:${ports.db}/copypaste`;
  return {
    setup,
    adminDbUrl: `postgresql://postgres:${read("POSTGRES_PASSWORD")}@${db}`,
    s3: { endpoint: `http://127.0.0.1:${ports.s3}`, ...s3 },
    signingKey: read("REALTIME_SIGNING_KEY"),
    supabase: null,
    appDbUrl: `postgresql://app:${read("APP_DB_PASSWORD")}@${db}`,
  };
}

/** The realtime server's settings beside a stack, when live sync goes through it. */
export type OwnRealtime = { url: string; serverSecret: string };

/**
 * Our realtime server's environment beside `stack`, at `realtime`: the public half of the stack's
 * signing key, derived from it, and the server secret the app posts with.
 */
export function realtimeEnv(stack: LocalStack, realtime: OwnRealtime): Record<string, string> {
  return {
    REALTIME_PUBLIC_KEY: JSON.stringify(publicJwkOf(stack.signingKey)),
    REALTIME_SERVER_SECRET: realtime.serverSecret,
  };
}

/**
 * The app's environment on `stack`: its database, files on the stack's S3 store, and live sync
 * on Supabase's Realtime, or on our realtime server at `realtime` (the standalone stack's only),
 * its driver named either way: unnamed, the app would run without live sync.
 */
export function appEnv(stack: LocalStack, realtime: OwnRealtime | null): Record<string, string> {
  if (stack.setup === "standalone" && realtime === null) {
    throw new Error("The standalone stack syncs live only through our realtime server");
  }
  const secrets = stackSecrets(stack.setup);
  const database: Record<string, string> = stack.supabase
    ? {
        NEXT_PUBLIC_SUPABASE_URL: stack.supabase.url,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.supabase.publishableKey,
        SUPABASE_SECRET_KEY: stack.supabase.secretKey,
      }
    : { DB_DRIVER: "postgres", DATABASE_URL: stack.appDbUrl ?? "" };
  return {
    ...database,
    REALTIME_SIGNING_KEY: stack.signingKey,
    REALTIME_TOPIC_SECRET: secrets.REALTIME_TOPIC_SECRET ?? "",
    CRON_SECRET: secrets.CRON_SECRET ?? "",
    STORAGE_DRIVER: "s3",
    S3_ENDPOINT: stack.s3.endpoint,
    S3_REGION,
    S3_BUCKET: FILES_BUCKET,
    S3_FORCE_PATH_STYLE: "true",
    S3_ACCESS_KEY_ID: stack.s3.accessKeyId,
    S3_SECRET_ACCESS_KEY: stack.s3.secretAccessKey,
    S3_PUBLIC_URL: "",
    ...(realtime
      ? {
          NEXT_PUBLIC_REALTIME_DRIVER: "copypaste",
          NEXT_PUBLIC_REALTIME_URL: realtime.url,
          REALTIME_SERVER_SECRET: realtime.serverSecret,
        }
      : { NEXT_PUBLIC_REALTIME_DRIVER: "supabase" }),
  };
}

/**
 * A schema-only pg_dump as `pnpm db:types` commits it (packages/db/schema.sql): what each function
 * and table is now, which no single migration shows. The lines that change from one dump or
 * Postgres patch release to the next (its version, the `\restrict` key) are left out.
 */
export const stableSchemaDump = (dump: string): string =>
  dump
    .split("\n")
    .filter((line) => !/^\\(un)?restrict |^-- Dumped (from|by) /.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
