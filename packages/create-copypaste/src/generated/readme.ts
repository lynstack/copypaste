import { NO_FILE_STORE, type DbDriverName, type StorageDriverName } from "@copypaste/config/define";
import { NO_LIVE_SYNC, type RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import { PACKAGE_MANAGER_USE } from "../package-managers.ts";
import type { Runtime, StandaloneSpec } from "../selection.ts";

/** Where the docs are, which a project of its own links to. */
const DOCS = "https://github.com/lynstack/copypaste/blob/main/docs";

const RUNTIME_NAMES: Record<Runtime, string> = {
  vercel: "Vercel",
  node: "a Node server in Docker",
};

const DB_NAMES: Record<DbDriverName, string> = {
  postgrest: "Supabase's REST API",
  postgres: "a Postgres connection of its own",
};

const STORAGE_NAMES: Record<StorageDriverName, string> = {
  s3: "an S3-compatible bucket",
};

const REALTIME_NAMES: Record<RealtimeDriverName, string> = {
  supabase: "Supabase Realtime",
  copypaste: "CopyPaste's realtime server, run from its image (`realtime/`)",
};

/** What the README says of a host that installs no storage driver. */
const WITHOUT_FILES = `none (clips hold text alone); \`STORAGE_DRIVER=${NO_FILE_STORE}\` says so`;

/** What the README says of a host that installs no realtime driver. */
const WITHOUT_LIVE_SYNC = `none (pages still save and load, and catch up when looked at); \`NEXT_PUBLIC_REALTIME_DRIVER=${NO_LIVE_SYNC}\` says so`;

/** "a", or "a and b": no axis offers more than two. */
const listed = (names: readonly string[]): string => names.join(" and ");

/** What a host's README says of it beside its choices: how it runs scripts, what it runs. */
type Facts = {
  install: string;
  run: (script: string) => string;
  create: string;
  /** It runs CopyPaste's realtime server, from realtime/. */
  ownRealtime: boolean;
  /** It reaches a Postgres of its own, whose roles the migrations make, as a superuser. */
  ownPostgres: boolean;
};

/** The database's superuser's URL, on `host`, which applies the migrations. */
const superuserUrl = (host: string) => `postgresql://postgres:…@${host}:5432/copypaste`;

/** How the migrations are applied before the app first runs, in the README's local steps. */
function migrateStep({ run, ownPostgres }: Facts): string {
  if (!ownPostgres) {
    return `Apply the migrations to the Supabase project \`DATABASE_URL\` names: \`${run("db:migrate")}\`.`;
  }
  return `Apply the migrations as the database's superuser, since the first makes the roles the
   schema grants to:

   \`\`\`sh
   DATABASE_URL=${superuserUrl("localhost")} ${run("db:migrate")}
   \`\`\`

   Then make the app's own login, the user \`DATABASE_URL\` names in \`.env.local\`
   ([Database](${DOCS}/database.md#drivers)).`;
}

/** Each step of running the host on this machine, in order. */
function localSteps(facts: Facts): string[] {
  return [
    `\`${facts.install}\``,
    "Copy `.env.example` to `.env.local` and fill it in: it says what each setting holds.",
    migrateStep(facts),
    ...(facts.ownRealtime
      ? [
          `Start the realtime server: \`cd realtime\`, copy \`.env.example\` to \`.env\` with the app's
   server secret and its signing key's public half, then \`docker compose up --detach\`.`,
        ]
      : []),
    `\`${facts.run("dev")}\`, then open http://localhost:27100.`,
  ];
}

/** How a host on each runtime is deployed, with the docs page that says more. */
const DEPLOY: Record<Runtime, (facts: Facts) => string> = {
  vercel: ({ ownRealtime }) => `### Vercel

Import the repository in Vercel and add the settings of \`.env.example\` to the project.
\`vercel.json\` schedules the daily cleanup. [Deploy to Vercel](${DOCS}/deploy/vercel.md) walks
through it.${ownRealtime ? VERCEL_REALTIME : ""}`,
  node: ({ run, ownRealtime, ownPostgres }) => `### A Node server

Fill in \`.env\` as \`.env.example\` says${ownRealtime ? REALTIME_ENV : ""}, then:

\`\`\`sh
${ownPostgres ? MIGRATE_AS_SUPERUSER : "docker compose run --rm migrate"}   # once, and after each upgrade
docker compose up --build --detach
\`\`\`

\`compose.yml\` runs the app on port 27100 of this machine alone, and its daily cleanup; put a
proxy in front of it for HTTPS. Without Docker, \`${run("build")}\` then \`${run("start")}\`.
[Node server](${DOCS}/deploy/node-server.md) walks through it.${ownPostgres ? APP_LOGIN : ""}`,
};

/** The realtime server's settings, which Compose reads beside the app's. */
const REALTIME_ENV =
  ", and `realtime/.env` as `realtime/.env.example` says, with the app's server secret and its signing key's public half";

/** The migrations as the superuser, on a host of its own Postgres (the app's login can't). */
const MIGRATE_AS_SUPERUSER = `docker compose run --rm -e DATABASE_URL=${superuserUrl("db-host")} migrate`;

/** The app's own login, which a host on its own Postgres makes after the first migration. */
const APP_LOGIN = `

On a Postgres of your own, the migrations run as its superuser, and the app as a login of its own
that you make after the first ([Database](${DOCS}/database.md#drivers)).`;

/** Where a host on Vercel runs our realtime server, which Vercel's functions can't hold. */
const VERCEL_REALTIME = `

Vercel's functions hold no websocket: run \`realtime/\` on a server of yours (\`.env\` there from
its \`.env.example\`, then \`docker compose up --detach\`), behind a proxy giving it an HTTPS
origin, and set \`NEXT_PUBLIC_REALTIME_URL\` to its \`wss://\` origin.
[Run the realtime server](${DOCS}/deploy/realtime-server.md) walks through it.`;

/** What an upgrade of a host on our realtime server raises beside the package. */
const REALTIME_UPGRADE = ", and the realtime image in `realtime/compose.yml` to the same";

/** README.md of a host that is a project of its own: what it is made of, how to run and ship it. */
export function readme(name: string, host: StandaloneSpec): string {
  const { selection } = host;
  const facts: Facts = {
    ...PACKAGE_MANAGER_USE[host.packageManager],
    ownRealtime: selection.realtime.includes("copypaste"),
    ownPostgres: selection.db.includes("postgres"),
  };
  const steps = localSteps(facts).map((step, at) => `${at + 1}. ${step}`);
  // A step of several paragraphs makes the list a loose one, its items a blank line apart.
  const stepGap = steps.some((step) => step.includes("\n\n")) ? "\n\n" : "\n";
  return `# ${name}

A [CopyPaste](https://github.com/lynstack/copypaste) site, a temporary online clipboard:

- Runs on: ${listed(selection.runtimes.map((runtime) => RUNTIME_NAMES[runtime]))}
- Database: ${listed(selection.db.map((driver) => DB_NAMES[driver]))}
- Files: ${selection.storage.length > 0 ? listed(selection.storage.map((driver) => STORAGE_NAMES[driver])) : WITHOUT_FILES}
- Live sync: ${selection.realtime.length > 0 ? listed(selection.realtime.map((driver) => REALTIME_NAMES[driver])) : WITHOUT_LIVE_SYNC}

Made with \`@lynstack/create-copypaste\`. The app itself is the \`@lynstack/copypaste\` package;
these files mount it and hand it its settings, and are yours to change.

## Run it locally

${steps.join(stepGap)}

## Deploy

${selection.runtimes.map((runtime) => DEPLOY[runtime](facts)).join("\n\n")}

## Open it to the public

The app counts no requests: set a rate limit in front of it, and the sizes your plans allow, before
people you don't know use the site. [Limits and abuse](${DOCS}/limits.md#before-you-open-a-site) lists
what to set.

## Upgrade

Raise \`@lynstack/copypaste\` to a newer version${facts.ownRealtime ? REALTIME_UPGRADE : ""}, then apply
its migrations before the new version serves, as you first did${facts.ownPostgres ? " (as the database's superuser)" : ""}.
Nothing writes this project's files again: they are yours. A newer version may need a change in
them (a dependency's version, a file the templates hold); to see what it writes, create a host
of the same choices in a new folder (\`${facts.create}\`) and compare.
[Configuration](${DOCS}/configuration.md) lists every setting.
`;
}
