import {
  appEnv,
  isStackSetup,
  localStack,
  realtimeEnv,
  stackSecrets,
} from "@copypaste/local-stack";
import type { PlaywrightTestConfig } from "@playwright/test";
import { HOST_DIRS } from "./e2e-hosts.mts";

/** Where our realtime server listens when the tests run on it (`E2E_STACK=standalone`). */
export const REALTIME_PORT = 27132;

/** One server Playwright starts before a suite, and stops after. */
export type E2eServer = Extract<
  NonNullable<PlaywrightTestConfig["webServer"]>,
  readonly unknown[]
>[number];

/**
 * The path the build under test mounts the app under (`COPYPASTE_BASE_PATH`, read at its build):
 * "" at the root, as by default, or one such as "/paste", as CI runs the reference host's suite
 * again.
 */
export const BASE_PATH = process.env.COPYPASTE_BASE_PATH ?? "";

/**
 * How the host's build under test is made and served (`E2E_HOST`): `workspace`, apps/host-next
 * on the packages' sources, the default; or `published`, the host the generator writes for
 * apps/host-next's choices outside the workspace, on @lynstack/copypaste packed and installed from
 * its tarball (`published-host.mts`), the built dist/ a host gets from npm.
 */
const HOST_COMMANDS = {
  workspace: { build: "pnpm --filter host-next build", start: "pnpm --filter host-next start" },
  published: {
    build: "pnpm --filter @copypaste/e2e published-host build",
    start: "pnpm --filter @copypaste/e2e published-host start",
  },
} as const;

function isE2eHost(host: string): host is keyof typeof HOST_COMMANDS {
  return Object.hasOwn(HOST_COMMANDS, host);
}

function hostUnderTest(): keyof typeof HOST_COMMANDS {
  const host = process.env.E2E_HOST ?? "workspace";
  if (!isE2eHost(host)) throw new Error(`E2E_HOST names no host: ${host}`);
  return host;
}

const host = hostUnderTest();
const commands = HOST_COMMANDS[host];

/** The apps/host-next folder of the build under test, whose `.next` holds what it serves. */
export const HOST_DIR = HOST_DIRS[host];

/** The command that serves the host's build under test, once `e2eSite`'s server has made it. */
export const HOST_START = commands.start;

/** One of the app's paths (`/` its home, `/clip`, `/api/…`) below `BASE_PATH`. */
export function sitePath(path: string): string {
  if (BASE_PATH === "") return path;
  if (path === "/") return BASE_PATH;
  return path.startsWith("/?") ? `${BASE_PATH}${path.slice(1)}` : `${BASE_PATH}${path}`;
}

/**
 * The site a suite of end-to-end tests runs against, at `port`: the host's production build on
 * the local stack `E2E_STACK` names (`pnpm stack:up <setup>`): `supabase`, Supabase's own
 * services, the default, or `standalone`, plain Postgres and an S3 store with live sync through
 * our realtime server. No hosted service is reached. `env` is the app's settings on that stack;
 * `servers`, what Playwright starts: our realtime server first when the stack syncs through it,
 * then the build, open whatever the developer's own .env sets, mounted under `BASE_PATH`.
 * `baseURL` is the site's origin: a suite names each path with `sitePath`.
 */
export function e2eSite(port: number) {
  const setup = process.env.E2E_STACK ?? "supabase";
  if (!isStackSetup(setup)) throw new Error(`E2E_STACK names no stack: ${setup}`);
  const ownRealtime =
    setup === "standalone"
      ? {
          url: `ws://localhost:${REALTIME_PORT}`,
          serverSecret: stackSecrets(setup).REALTIME_SERVER_SECRET ?? "",
        }
      : null;
  const stack = localStack(setup);
  const env = {
    ...appEnv(stack, ownRealtime),
    NEXT_TELEMETRY_DISABLED: "1",
    COPYPASTE_BASE_PATH: BASE_PATH,
  };
  const baseURL = `http://localhost:${port}`;
  const reuseExistingServer = !process.env.CI;
  const realtime: E2eServer[] = ownRealtime
    ? [
        {
          command: "pnpm --filter realtime-node start",
          url: `http://localhost:${REALTIME_PORT}/health`,
          env: { ...realtimeEnv(stack, ownRealtime), PORT: String(REALTIME_PORT) },
          reuseExistingServer,
        },
      ]
    : [];
  const site: E2eServer = {
    // The host by its package's name, as our realtime server is: no path into apps/.
    command: `${commands.build} && ${HOST_START}`,
    // The app's home page: below a base path, the root is no page of the app's.
    url: `${baseURL}${sitePath("/")}`,
    env: { ...env, PORT: String(port), SITE_PASSWORD: "" },
    reuseExistingServer,
    timeout: 300_000,
  };
  return { setup, env, baseURL, servers: [...realtime, site] };
}

/** The password `lockedServer` locks its site with. */
export const LOCKED_SITE_PASSWORD = "end-to-end site password";

/**
 * The same build as `site` served again at `port`, locked by `LOCKED_SITE_PASSWORD`: listed after
 * `site.servers`, which Playwright starts first, so the build is done by then.
 */
export function lockedServer(site: ReturnType<typeof e2eSite>, port: number): E2eServer {
  return {
    command: HOST_START,
    url: `http://localhost:${port}${sitePath("/")}`,
    env: { ...site.env, PORT: String(port), SITE_PASSWORD: LOCKED_SITE_PASSWORD },
    reuseExistingServer: !process.env.CI,
  };
}
