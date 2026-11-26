import path from "node:path";
import { readAtBuildOf } from "@copypaste/config/variables";
import generator from "../../package.json" with { type: "json" };
import type { HostSpec, StandaloneSpec, WorkspaceSpec } from "../selection.ts";
import type { WorkspaceHost } from "./dockerfile.ts";
import { choicesOf } from "./env-example.ts";
import { CLEANUP_SCHEDULE } from "./vercel-json.ts";

/** The realtime server's image, at the version that goes with the generator's package. */
const REALTIME_IMAGE = `ghcr.io/lynstack/copypaste-realtime-node:${generator.version}`;

/**
 * The cleanup's job: crond gives jobs no environment, so the secret waits in a file the job reads
 * when it runs, never in the crontab, which crond can log. As infra/docker/cleanup.yml's
 * (compose.test.ts compares them).
 */
export const CLEANUP_COMMAND = `umask 077 && printf %s "$$CRON_SECRET" > /run/cron-secret &&
        echo "$$CLEANUP_SCHEDULE"' wget -q -O - --header "Authorization: Bearer $(cat /run/cron-secret)"
        http://app:27100/api/cron/cleanup > /proc/1/fd/1 2>&1' | crontab - && exec crond -f`;

/**
 * The `build:` lines that find the image's Dockerfile: the project's own folder, or, for a host
 * in a workspace, the workspace's root, which holds the lockfile.
 */
function buildSource(at: WorkspaceHost | null): string {
  if (at === null) return "      context: .\n";
  const root = path.posix.relative(at.path, ".");
  return `      context: ${root}\n      dockerfile: ${at.path}/Dockerfile\n`;
}

/**
 * The migrations, applied to the database DATABASE_URL names by `docker compose run --rm
 * migrate`: a profile of its own, so `up` leaves it.
 */
const migrateService = (source: string) => `
  # Applies the migrations not yet applied: \`docker compose run --rm migrate\`, with DATABASE_URL
  # set to a user that may make the schema (.env.example says which).
  migrate:
    build:
${source}      target: migrate
    env_file: .env
    profiles:
      - migrate
`;

/** realtime/compose.yml: the realtime server from its image, for a host outside the workspace. */
export function realtimeCompose(): string {
  return `# The realtime server, from its image: \`docker compose up --detach\` here, on the settings in
# .env (.env.example says what each holds). It listens on this machine alone: a proxy in front
# gives browsers its wss:// origin, the app's NEXT_PUBLIC_REALTIME_URL.
services:
  realtime:
    image: ${REALTIME_IMAGE}
    env_file: .env
    ports:
      - "127.0.0.1:27101:27101"
    restart: unless-stopped
`;
}

/**
 * The compose.yml of `host`, built from `at` in its workspace, or from its own folder (null).
 * Only a host of its own runs our realtime server from its image: a workspace runs its own
 * (apps/realtime-node).
 */
function appCompose(host: HostSpec, at: WorkspaceHost | null): string {
  const ownRealtime = at === null && host.selection.realtime.includes("copypaste");
  const source = buildSource(at);
  const args = readAtBuildOf(choicesOf(host))
    .map((name) => `        ${name}: \${${name}:-}`)
    .join("\n");
  const include = ownRealtime ? "include:\n  - realtime/compose.yml\n\n" : "";
  // Inside the project's network the app reaches the realtime server by its service's name.
  const internal = ownRealtime
    ? "    environment:\n      REALTIME_INTERNAL_URL: http://realtime:27101\n"
    : "";
  return `# The app and its daily cleanup, as Vercel runs them: \`docker compose up --build --detach\`,
# on the settings in .env, which Compose also reads for the build's arguments.
${include}services:
  app:
    build:
${source}      args:
${args}
    env_file: .env
${internal}    # Loopback only: Docker's published ports bypass the host's firewall, so a proxy on this
    # machine is the only way in.
    ports:
      - "127.0.0.1:27100:27100"
    restart: unless-stopped
    # Lets requests in flight and their after() callbacks finish.
    stop_grace_period: 30s

  cleanup:
    image: alpine:3.23
    command:
      - sh
      - -c
      - >-
        ${CLEANUP_COMMAND}
    environment:
      CRON_SECRET: \${CRON_SECRET:?set it in .env}
      CLEANUP_SCHEDULE: ${CLEANUP_SCHEDULE}
    depends_on:
      - app
    restart: unless-stopped
${migrateService(source)}`;
}

/**
 * compose.yml: the app built from its Dockerfile and its daily cleanup, with the realtime server
 * when the host runs ours, for a host on Node outside the workspace.
 */
export const hostCompose = (host: StandaloneSpec): string => appCompose(host, null);

/**
 * compose.yml of a host on Node in a workspace, at `at`: the app built from the workspace's root
 * and its daily cleanup (`pnpm docker:up` in this repository).
 */
export const workspaceCompose = (host: WorkspaceSpec, at: WorkspaceHost): string =>
  appCompose(host, at);
