import { AsyncLocalStorage } from "node:async_hooks";
import { createClipApi, type OwnerTokens } from "@copypaste/client/api";
import { type AddressBudgets, type SiteLimits, withoutFiles } from "@copypaste/core/limits";
import type { RefusalCode } from "@copypaste/core/refusals";
import { createPostgresDriver, SERVICE_ROLE } from "@copypaste/db/postgres";
import { db as testDb, one, setupMigratedDbPerStatement } from "@copypaste/db/test-db";
import { randomOwnerToken } from "@copypaste/protocol/api";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import type { StorageDriver } from "@copypaste/storage/driver";
import { afterEach, beforeEach, vi } from "vitest";
import { createApiHandler } from "../src/api-handler.ts";
import { matchRoute, ROUTE_TABLE, type ApiRouteTemplate } from "../src/api-route-template.ts";
import { createApiRoutes } from "../src/api-routes.ts";
import { handle, refused } from "../src/http.ts";
import type { ServerDeps } from "../src/server-deps.ts";
import { TEST_FILE_STORAGE_LIMIT_BYTES, testLiveSync } from "../src/test/test-deps.ts";
import { testLog } from "../src/test/test-log.ts";

/** Where the test site serves the device under test, whose requests it records and stages. */
export const SITE_ORIGIN = "https://site.test";
/** The request header the test site's proxy writes each device's address in. */
export const ADDRESS_HEADER = "x-forwarded-for";
/** A database size limit no test's database nears: larger than PGlite's own files. */
const ROOMY_DATABASE_BYTES = 1_000_000_000_000;

/**
 * Where the same site serves every other device: their requests change what the device under
 * test meets, and are never recorded nor staged.
 */
export const ELSEWHERE_ORIGIN = "https://elsewhere.site.test";

/** Where its file store serves the links the API hands out. */
export const STORE_ORIGIN = "https://store.test";

/**
 * What goes wrong with the next request a test names, as a network would have it: never sent
 * (`offline`), carried out with its response lost on the way back (`answerLost`), or given
 * a response of the test's (a 503, or `refusal`'s) without reaching the routes.
 */
export type Fault = "offline" | "answerLost" | ((req: Request) => Response | Promise<Response>);

type Method = "GET" | "PUT" | "POST" | "DELETE";

export type { ApiRouteTemplate };

/**
 * A request the device under test sent, by its route's template, with its JSON body (none when it
 * had none); `fault` when one was staged on it.
 */
export type SiteRequest = {
  method: string;
  route: ApiRouteTemplate;
  body?: unknown;
  fault?: Fault;
};

/** An announcement the server broadcast to a channel, as a realtime server would pass it on. */
export type Broadcast = { topic: string; event: string; payload: Record<string, unknown> };

/** What to do to the next request a test names: make it go wrong, or run something first. */
type Staged = { method: Method; route: ApiRouteTemplate } & (
  { fault: Fault } | { before: (req: Request) => Promise<unknown> }
);

/** Owner tokens a device holds in memory, as a browser's storage holds them. */
export function memoryOwnerTokens(): OwnerTokens {
  const tokens = new Map<string, string>();
  return {
    get: (slug) => tokens.get(slug) ?? null,
    claim: (slug) => {
      const token = tokens.get(slug) ?? randomOwnerToken();
      tokens.set(slug, token);
      return token;
    },
    set: (slug, token) => void tokens.set(slug, token),
    drop: (slug, token) => {
      if (tokens.get(slug) === token) tokens.delete(slug);
    },
  };
}

/**
 * The API's client for a device of its own: another device by default (`ELSEWHERE_ORIGIN`), or
 * the device under test (`SITE_ORIGIN`).
 */
export const deviceApi = (origin = ELSEWHERE_ORIGIN, ownerTokens = memoryOwnerTokens()) =>
  createClipApi({ url: (path) => `${origin}${path}`, ownerTokens });

/** `Date` as the test file loaded, which a test's fake would replace. */
const REAL_DATE = Date;

/** The time the last request reached the routes at, in epoch ms. */
let lastRequestAt = 0;

/**
 * Waits for the clock to pass the last request's millisecond: PGlite reads its clock from
 * JavaScript, to the millisecond, where Postgres counts microseconds, so two writes could share
 * a `created_at` (a clip made again, two files) that a server never gives them.
 */
async function nextMillisecond() {
  if (globalThis.Date !== REAL_DATE) {
    throw new Error("The test site's database reads the real clock: fake timers, not Date");
  }
  while (Date.now() <= lastRequestAt) await new Promise((resolve) => setImmediate(resolve));
  lastRequestAt = Date.now();
}

/** The template of the API route `pathname` is, or null when it is none. */
function routeOf(pathname: string): ApiRouteTemplate | null {
  for (const template of Object.keys(ROUTE_TABLE) as ApiRouteTemplate[]) {
    if (matchRoute(template, pathname)) return template;
  }
  return null;
}

/** The file store: each object's bytes in memory, put and read through the links it issues. */
function memoryStore(objects: Map<string, Uint8Array>) {
  /** The size each upload link accepts, by its key, as a signed link pins it. */
  const accepts = new Map<string, number>();
  const driver: StorageDriver = {
    directUpload: async (key, size) => {
      accepts.set(key, size);
      return { url: `${STORE_ORIGIN}/${key}`, headers: {} };
    },
    downloadUrl: async (key) => `${STORE_ORIGIN}/${key}`,
    objectSize: async (key) => objects.get(key)?.byteLength ?? null,
    copyObject: async (from, to) => {
      const bytes = objects.get(from);
      if (!bytes) throw new Error("Storage copy failed (404)");
      objects.set(to, Uint8Array.from(bytes));
    },
    deleteObjects: async (keys) => {
      for (const key of keys) objects.delete(key);
      return [];
    },
    browserOrigins: () => [STORE_ORIGIN],
  };
  /** Responds to a link's `PUT` (only of the size it was issued for) or `GET`. */
  async function serve(req: Request): Promise<Response> {
    const key = decodeURIComponent(new URL(req.url).pathname.slice(1));
    if (req.method === "PUT") {
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (accepts.get(key) !== bytes.byteLength) return new Response(null, { status: 403 });
      objects.set(key, bytes);
      return new Response(null, { status: 200 });
    }
    const bytes = objects.get(key);
    return bytes ? new Response(Uint8Array.from(bytes)) : new Response(null, { status: 404 });
  }
  return { driver, serve };
}

/**
 * The real API (`createApiRoutes`) on every migration applied to PGlite, a file store in memory
 * and live sync whose announcements reach `onBroadcast`'s listeners (`site.liveSync` off: none),
 * served through a `fetch` this sets as the global one for each test: a
 * client under test talks to the server's own rules, not to a copy of them. Each request's
 * statements commit on their own, as on a server, and each test starts on an empty database
 * (`setupMigratedDbPerStatement`) and store, each request at a millisecond of its own on the real
 * clock (a test may fake timers, never `Date`). Call it at a test file's top level.
 *
 * Only what lies outside the server is staged: `failNext` makes a request go wrong as a network
 * would, or responds to it with a refusal too costly to reach for real (`refusal`); `onNext`
 * commits another device's change just before it. What PGlite can't show (two sessions, Supabase's
 * grants) is `pnpm test:db`'s.
 */
export function setupTestSite() {
  setupMigratedDbPerStatement(SERVICE_ROLE);

  const db = createPostgresDriver(
    async (text, params) => (await testDb.query<Record<string, unknown>>(text, params)).rows,
  );

  const site = {
    /** Every request the device under test sent to the API, in order, faulted ones included. */
    requests: [] as SiteRequest[],
    /** The bytes of each stored object, by its key. */
    stored: new Map<string, Uint8Array>(),
    /** The limits the site's operator sets, read on each request. */
    limits: TEST_SITE_LIMITS as SiteLimits,
    /**
     * Whether the site runs a file store: without one it keeps the objects it stored, reaches
     * none of them, and holds clips to no files, as a host's config makes of such a host.
     */
    fileStore: true,
    /** Whether the site has live sync: it grants channels and announces each change on them. */
    liveSync: true,
    /** The database's size limit, in bytes: no clip is made at `DATABASE_FULL_SHARE` of it. */
    databaseSizeLimitBytes: ROOMY_DATABASE_BYTES,
    /**
     * What the site holds each address to in a day, in bytes; null: it reads no address. Set, its
     * proxy writes `address` in `ADDRESS_HEADER` on every request, whatever the device sent there.
     */
    addressBudgets: null as Omit<AddressBudgets, "header"> | null,
    /** The address the site's proxy sees every device at. */
    address: "203.0.113.7",
    /** Every announcement the server broadcast, in order. */
    broadcasts: [] as Broadcast[],
  };
  /** Who hears each announcement as it is broadcast, as devices on its channel would. */
  let listeners: ((broadcast: Broadcast) => Promise<unknown> | void)[] = [];
  const liveSync = testLiveSync();
  const realtime = {
    broadcast: async (topic: string, event: string, payload: Record<string, unknown>) => {
      const broadcast = { topic, event, payload };
      site.broadcasts.push(broadcast);
      for (const hear of listeners) await hear(broadcast);
    },
  };
  let staged: Staged[] = [];
  let store = memoryStore(site.stored);
  /** The work each request's route left to run once it responded, by request. */
  const leftToRun = new AsyncLocalStorage<Promise<void>[]>();
  /** The requests still being handled, which a test's end waits for before the tables empty. */
  const answering = new Set<Promise<unknown>>();

  const deps: ServerDeps = {
    db: () => db,
    storage: () => (site.fileStore ? store.driver : null),
    liveSync: () => (site.liveSync ? { ...liveSync, driver: () => realtime } : null),
    cronSecret: () => null,
    siteLimits: () => (site.fileStore ? site.limits : withoutFiles(site.limits)),
    databaseSizeLimitBytes: () => site.databaseSizeLimitBytes,
    fileStorageLimitBytes: () => TEST_FILE_STORAGE_LIMIT_BYTES,
    addressBudgets: () => site.addressBudgets && { header: ADDRESS_HEADER, ...site.addressBudgets },
    log: testLog,
    after: (task) => {
      const tasks = leftToRun.getStore();
      if (!tasks) throw new Error("after() called outside a request");
      tasks.push(task());
    },
  };
  const handler = createApiHandler(createApiRoutes(deps));

  /**
   * Responds to `req` once the work its route left to run after responding is done too, so what it
   * announces is heard before the client goes on; that work failing fails the request.
   */
  async function answer(sent: Request): Promise<Response> {
    await nextMillisecond();
    // As a reverse proxy does: the address it saw, in place of whatever the device wrote there.
    const req = new Request(sent);
    req.headers.set(ADDRESS_HEADER, site.address);
    const tasks: Promise<void>[] = [];
    const res = await leftToRun.run(tasks, () => handler(req));
    await Promise.all(tasks);
    return res;
  }

  /** `fetch` on the site, counted in `answering` till it settles. */
  function siteFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const answered = fetchFromSite(input, init);
    const settled = answered.catch(() => undefined).finally(() => answering.delete(settled));
    answering.add(settled);
    return answered;
  }

  async function fetchFromSite(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin === STORE_ORIGIN) return store.serve(req);
    if (url.origin === ELSEWHERE_ORIGIN) return answer(req);
    if (url.origin !== SITE_ORIGIN) throw new Error(`The test site has no ${req.url}`);
    const route = routeOf(url.pathname);
    if (!route) return answer(req);
    const text = await req.clone().text();
    const at = staged.findIndex((s) => s.method === req.method && s.route === route);
    const stage = at === -1 ? undefined : staged.splice(at, 1)[0];
    if (stage && "before" in stage) await stage.before(req);
    const fault = stage && "fault" in stage ? stage.fault : undefined;
    site.requests.push({
      method: req.method,
      route,
      ...(text ? { body: JSON.parse(text) as unknown } : {}),
      ...(fault ? { fault } : {}),
    });
    if (fault === "offline") throw new TypeError("fetch failed");
    if (fault === "answerLost") {
      await answer(req);
      throw new TypeError("fetch failed");
    }
    return fault ? fault(req) : answer(req);
  }

  beforeEach(async () => {
    site.requests = [];
    site.stored.clear();
    site.limits = TEST_SITE_LIMITS;
    site.fileStore = true;
    site.liveSync = true;
    site.databaseSizeLimitBytes = ROOMY_DATABASE_BYTES;
    site.addressBudgets = null;
    site.address = "203.0.113.7";
    site.broadcasts = [];
    listeners = [];
    staged = [];
    store = memoryStore(site.stored);
    vi.stubGlobal("fetch", siteFetch);
  });
  /**
   * Resolves once no request is being handled, those sent from what a response set off included.
   * The database runs in tasks of its own, which fake timers neither run nor wait for.
   */
  async function settled() {
    while (answering.size > 0) await Promise.all(answering);
  }
  // Runs before `setupMigratedDbPerStatement` empties the tables (after-hooks run last-registered
  // first), so a request a client left running ends inside the test it was sent in.
  afterEach(settled);

  return {
    site,
    /** Makes the next `method` request to `route` go wrong as `fault` says. */
    failNext(method: Method, route: ApiRouteTemplate, fault: Fault) {
      staged.push({ method, route, fault });
    },
    /**
     * Runs `before` on the device under test's next `method` request to `route` as it is sent,
     * then sends it on: another device's change committing just before it, as in a race.
     */
    onNext(method: Method, route: ApiRouteTemplate, before: (req: Request) => Promise<unknown>) {
      staged.push({ method, route, before });
    },
    settled,
    /** Calls `hear` with each announcement the server broadcasts from now, as it is sent. */
    onBroadcast(hear: (broadcast: Broadcast) => Promise<unknown> | void) {
      listeners.push(hear);
    },
    /**
     * A fault responding with the route's refusal `code` as every route responds with one
     * (`handle`, `refused`): for a state too costly to reach for real, as a log of 500 updates.
     */
    refusal(code: RefusalCode): Fault {
      return (req) =>
        handle(async () => {
          throw refused(code);
        })(deps)(req, { params: Promise.resolve({}), route: "staged" });
    },
    /** The requests sent, as `METHOD route`, faulted ones included. */
    sent: () => site.requests.map(({ method, route }) => `${method} ${route}`),
    /**
     * The clip stored under `slug` as the database holds it, read without renewing it; null when
     * there is none.
     */
    async stored(slug: string) {
      const row = await one<{ clip: StoredClip | null }>(
        `select (select to_jsonb(c) - 'owner_token_hash' from clips c where slug = $1) as clip`,
        [slug],
      );
      return row.clip;
    },
  };
}

/** A clip's row as `stored` reads it, the columns a test checks. */
export type StoredClip = {
  id: string;
  slug: string;
  content: string;
  version: number;
  encrypted: boolean;
  key_id: string | null;
  burn_after_read: boolean;
  created_at: string;
  expires_at: string | null;
};

export type TestSite = ReturnType<typeof setupTestSite>;
