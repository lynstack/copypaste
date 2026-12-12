import { NO_LIVE_SYNC } from "@copypaste/protocol/realtime-drivers";
import { DB_DRIVERS } from "../db-settings.ts";
import {
  chosenDriver,
  chosenRealtime,
  dbOn,
  inWorkspace,
  not,
  outsideWorkspace,
  realtimeOn,
  runsWith,
  withLiveSync,
  type ChoicesMatch,
} from "./choices.ts";
import type { EnvSection } from "./env-variable.ts";

const liveSyncInWorkspace: ChoicesMatch = (choices) =>
  withLiveSync(choices) && inWorkspace(choices);
const liveSyncOutsideWorkspace: ChoicesMatch = (choices) =>
  withLiveSync(choices) && outsideWorkspace(choices);

/** The settings of the drivers beside the Supabase project's. */
export const DRIVER_SECTIONS: readonly EnvSection[] = [
  {
    title: (choices) =>
      dbOn("postgrest")(choices)
        ? "Database on another API than the Supabase project's"
        : "Database",
    intro: [],
    blocks: [
      [
        {
          name: "DB_DRIVER",
          comment: [
            "Optional. postgrest (the default: a PostgREST API, the project above's unless POSTGREST_URL",
            "names another) or postgres (the database at DATABASE_URL, directly). docs/database.md.",
          ],
          value: chosenDriver("db", DB_DRIVERS[0]),
        },
        {
          name: "POSTGREST_URL",
          comment: [
            "Optional, with DB_DRIVER=postgrest. A PostgREST API of your own, in place of the Supabase",
            "project's: its REST root, e.g. https://api.example.com. Empty, the project above's /rest/v1,",
            "with its secret key as the API key; the two below are then not read.",
          ],
          when: dbOn("postgrest"),
        },
        {
          name: "POSTGREST_TOKEN",
          comment: [
            "Required with POSTGREST_URL. Server only, a secret. A JWT whose role is service_role, signed",
            "with the API's JWT secret, sent as the Bearer token of every call.",
          ],
          when: dbOn("postgrest"),
        },
        {
          name: "POSTGREST_API_KEY",
          comment: [
            "Optional, with POSTGREST_URL. Server only, a secret. What a gateway in front of the API asks",
            "for in the apikey header. Empty, none is sent.",
          ],
          when: dbOn("postgrest"),
        },
        {
          name: "DATABASE_URL",
          comment: [
            {
              when: dbOn("postgres"),
              line: "Required with DB_DRIVER=postgres, and by `db:migrate`. Server only, a secret. The database,",
            },
            {
              when: dbOn("postgres"),
              line: "e.g. postgresql://app:password@localhost:5432/copypaste, for a user that may `set role",
            },
            { when: dbOn("postgres"), line: "service_role`." },
            {
              when: not(dbOn("postgres")),
              line: "Required by `db:migrate` alone: the app reaches the database through its API. Server only,",
            },
            { when: not(dbOn("postgres")), line: "a secret." },
            "`db:migrate` applies the migrations to the database it names, as a user that may make the",
            "schema, in place of the app's: a Supabase project's `postgres`, through its direct connection or",
            "its session pooler (Project settings -> Database, with ?sslmode=require), or a plain Postgres's",
            "superuser, the same every run, since it makes the roles the schema grants to (one with",
            "BYPASSRLS) and owns what it makes:",
            {
              when: runsWith("pnpm"),
              line: "DATABASE_URL=postgresql://postgres:…@localhost:5432/copypaste pnpm db:migrate",
            },
            {
              when: runsWith("npm"),
              line: "DATABASE_URL=postgresql://postgres:…@localhost:5432/copypaste npm run db:migrate",
            },
          ],
          value: (choices) =>
            dbOn("postgres")(choices) ? "postgresql://app:password@localhost:5432/copypaste" : "",
        },
        {
          name: "DATABASE_POOL_MAX",
          comment: [
            "Optional, with DB_DRIVER=postgres. The most connections each server process holds open to the",
            "database: 1 to 1000 [10]. Keep processes × this under the database's or pooler's own limit.",
          ],
          when: dbOn("postgres"),
        },
        {
          name: "DATABASE_POOLER",
          comment: [
            "Optional, with DB_DRIVER=postgres. session (the default: Postgres itself, or a pooler giving",
            "each client a connection of its own) or transaction (PgBouncer's or Supavisor's transaction",
            "mode). With transaction, DATABASE_URL's user must take on service_role by default:",
            "`alter role app set role service_role`. docs/database.md.",
          ],
          when: dbOn("postgres"),
        },
      ],
    ],
  },
  {
    // A host on Supabase Realtime alone, or without live sync, reads only its driver here.
    title: (choices) => {
      if (!realtimeOn("copypaste")(choices)) return "Live sync driver";
      return realtimeOn("supabase")(choices)
        ? "Live sync without Supabase Realtime"
        : "Live sync server";
    },
    intro: [],
    blocks: [
      [
        {
          name: "NEXT_PUBLIC_REALTIME_DRIVER",
          comment: [
            {
              when: withLiveSync,
              line: "Required for live sync. Read at build. What carries it: supabase (the Supabase project's",
            },
            {
              when: liveSyncInWorkspace,
              line: `Realtime), copypaste (our realtime server, \`pnpm realtime\`) or ${NO_LIVE_SYNC}. It picks both the`,
            },
            {
              when: liveSyncOutsideWorkspace,
              line: `Realtime), copypaste (our realtime server) or ${NO_LIVE_SYNC}. It picks both the`,
            },
            {
              when: withLiveSync,
              line: `browser's transport and how the server announces changes. Unset or ${NO_LIVE_SYNC}, the host runs without`,
            },
            {
              when: withLiveSync,
              line: "live sync: pages still save and load, and catch up when looked at.",
            },
            {
              when: not(withLiveSync),
              line: `Read at build. ${NO_LIVE_SYNC}: this host installs no realtime driver, so it runs without live sync.`,
            },
            {
              when: not(withLiveSync),
              line: "Pages still save and load, and catch up when looked at.",
            },
            "docs/architecture/live-sync.md.",
          ],
          value: chosenRealtime,
          readAtBuild: true,
        },
        {
          name: "NEXT_PUBLIC_REALTIME_URL",
          comment: [
            "Required with NEXT_PUBLIC_REALTIME_DRIVER=copypaste. Read at build. The realtime server's",
            {
              when: inWorkspace,
              line: "origin as browsers reach it, e.g. wss://realtime.example.com, or ws://localhost:27101 for",
            },
            {
              when: inWorkspace,
              line: "`pnpm realtime`. The app's server posts its announcements to the same origin over http(s), unless",
            },
            {
              when: outsideWorkspace,
              line: "origin as browsers reach it, e.g. wss://realtime.example.com, or ws://localhost:27101 for one",
            },
            {
              when: outsideWorkspace,
              line: "on this machine. The app's server posts its announcements to the same origin over http(s), unless",
            },
            "REALTIME_INTERNAL_URL is set; the CSP allows it.",
          ],
          value: "ws://localhost:27101",
          readAtBuild: true,
          when: realtimeOn("copypaste"),
        },
        {
          name: "REALTIME_SERVER_SECRET",
          comment: [
            "Required with NEXT_PUBLIC_REALTIME_DRIVER=copypaste, by the app and the realtime server alike.",
            "Server only. At least 32 random characters (`openssl rand -base64 32`) the app's server posts",
            "announcements with. The realtime server takes it, and REALTIME_SIGNING_KEY's public half, from",
            { when: inWorkspace, line: "its own settings (apps/realtime-node/.env.example)." },
            { when: outsideWorkspace, line: "its own settings (its own .env.example)." },
          ],
          value: "replace-with-openssl-rand-base64-32",
          when: realtimeOn("copypaste"),
        },
        {
          name: "REALTIME_INTERNAL_URL",
          comment: [
            "Optional. Server only. The realtime server's origin as the app's server reaches it, when it",
            "can't reach NEXT_PUBLIC_REALTIME_URL's, e.g. http://realtime:27101 inside Docker Compose. Empty,",
            "the app's server posts to NEXT_PUBLIC_REALTIME_URL's origin over http(s).",
          ],
          when: realtimeOn("copypaste"),
        },
        {
          name: "NEXT_PUBLIC_STUN_URLS",
          comment: [
            "Optional. Read at build. Up to 4 STUN servers, split by commas, that a direct transfer's",
            "browsers ask for their public address, e.g. stun:stun.cloudflare.com:3478. Unset, a file",
            "goes directly only between two devices on one network. The STUN server sees both devices'",
            "addresses.",
          ],
          value: "stun:stun.cloudflare.com:3478",
          readAtBuild: true,
          when: withLiveSync,
        },
      ],
    ],
  },
];
