import { readFileSync } from "node:fs";
import { consoleSpies, expectOneLine } from "@copypaste/logger/testing";
import { AT_HOST_ROOT, ROUTE_TABLE } from "@copypaste/server/api";
import { issuePass, UNLOCK_COOKIE, UNLOCKED_ENDPOINTS } from "@lynstack/copypaste/host/proxy";
import { createProxy } from "@lynstack/copypaste/next/proxy";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configuredShell } from "./configured-shell";

const proxy = createProxy(configuredShell);
const PASSWORD = "correct horse battery";
const SITE = "https://copy.example";

function request(path: string, init: { cookie?: string; method?: string; body?: string } = {}) {
  const headers = new Headers({ "accept-language": "vi-VN,vi;q=0.9" });
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.body !== undefined) headers.set("content-type", "application/x-www-form-urlencoded");
  return new NextRequest(`${SITE}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body,
  });
}

const isPassedThrough = (response: Response) => response.headers.get("x-middleware-next") === "1";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "supabase");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.co");
  vi.stubEnv("STORAGE_DRIVER", "s3");
  // An R2 bucket, set as docs/file-storage.md says.
  vi.stubEnv("S3_ENDPOINT", "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
  vi.stubEnv("S3_REGION", "auto");
  vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
  vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
  vi.stubEnv("S3_BUCKET", "files");
  vi.stubEnv("S3_PUBLIC_URL", "");
});

describe("proxy without a site password", () => {
  it("lets every request through with the app's security headers", async () => {
    vi.stubEnv("SITE_PASSWORD", "");
    const response = await proxy(request("/clip"));
    expect(isPassedThrough(response)).toBe(true);
    const csp = response.headers.get("content-security-policy");
    expect(csp).toContain("connect-src 'self' https://db.example.co wss://db.example.co");
    expect(csp).toContain("https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
  });

  it("leaves out only a malformed host, logging it once", async () => {
    vi.stubEnv("SITE_PASSWORD", "");
    vi.stubEnv("S3_PUBLIC_URL", "https://Files.example.com");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await proxy(request("/"));
    await proxy(request("/_next/static/chunks/app.js"));
    expect(isPassedThrough(response)).toBe(true);
    expect(response.headers.get("content-security-policy")).toContain(
      "connect-src 'self' https://db.example.co wss://db.example.co;",
    );
    expect(logged).toHaveBeenCalledOnce();
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("csp_config_error"));
  });

  it("allows only the files proxy when one is set", async () => {
    vi.stubEnv("SITE_PASSWORD", "");
    vi.stubEnv("S3_PUBLIC_URL", "files.example.com");
    const csp = (await proxy(request("/"))).headers.get("content-security-policy");
    expect(csp).toContain("https://files.example.com");
    expect(csp).not.toContain("r2.cloudflarestorage.com");
  });
});

describe("proxy's files source", () => {
  beforeEach(() => vi.stubEnv("SITE_PASSWORD", ""));
  const connectSrc = async () =>
    /connect-src ([^;]*)/.exec(
      (await proxy(request("/"))).headers.get("content-security-policy") ?? "",
    )?.[1];

  it.each(["none", ""])(
    "allows no file store, with no error, with the driver %j",
    async (driver) => {
      vi.stubEnv("STORAGE_DRIVER", driver);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await connectSrc()).toBe("'self' https://db.example.co wss://db.example.co");
      expect(logged).not.toHaveBeenCalled();
    },
  );

  it("allows the S3 store the settings name", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_ENDPOINT", "https://s3.eu-test-1.example.test");
    vi.stubEnv("S3_REGION", "eu-test-1");
    vi.stubEnv("S3_BUCKET", "files");
    vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
    vi.stubEnv("S3_FORCE_PATH_STYLE", "");
    expect(await connectSrc()).toBe(
      "'self' https://db.example.co wss://db.example.co https://files.s3.eu-test-1.example.test",
    );
  });

  it("names a store on the Supabase host once", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_ENDPOINT", "https://db.example.co/storage/v1/s3");
    vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
    vi.stubEnv("S3_REGION", "eu-test-1");
    vi.stubEnv("S3_BUCKET", "files");
    vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
    expect(await connectSrc()).toBe("'self' https://db.example.co wss://db.example.co");
  });

  it("allows the store, with no error, on a server that holds none of its secrets", async () => {
    vi.stubEnv("S3_ACCESS_KEY_ID", "");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await connectSrc()).toBe(
      "'self' https://db.example.co wss://db.example.co https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    );
    expect(logged).not.toHaveBeenCalled();
  });

  it("allows no store when the settings of its address are missing, logging which", async () => {
    vi.stubEnv("S3_BUCKET", "");
    const spies = consoleSpies();
    expect(await connectSrc()).toBe("'self' https://db.example.co wss://db.example.co");
    expect(JSON.parse(expectOneLine(spies.error))).toMatchObject({
      "event.name": "csp_config_error",
      "exception.message": "Missing S3_BUCKET",
    });
  });
});

describe("proxy's realtime source", () => {
  beforeEach(() => vi.stubEnv("SITE_PASSWORD", ""));
  const connectSrc = async () =>
    /connect-src ([^;]*)/.exec(
      (await proxy(request("/"))).headers.get("content-security-policy") ?? "",
    )?.[1];
  const R2 = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";

  it("allows our realtime server's websocket alone, and no Supabase host, on the copypaste driver", async () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "wss://realtime.example.co");
    expect(await connectSrc()).toBe(`'self' wss://realtime.example.co ${R2}`);
  });

  it("allows no Supabase host when its project URL is unset, which is no error", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await connectSrc()).toBe(`'self' ${R2}`);
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("proxy with SITE_PASSWORD set", () => {
  beforeEach(() => vi.stubEnv("SITE_PASSWORD", PASSWORD));

  it("locks the site, and opens it to a browser holding a pass for that password", async () => {
    expect((await proxy(request("/clip"))).status).toBe(401);
    const cookie = `${UNLOCK_COOKIE}=${issuePass(PASSWORD, Date.now())}`;
    expect(isPassedThrough(await proxy(request("/clip", { cookie })))).toBe(true);
  });

  it("lets every Vercel Cron job through, each to a route the API runs on a GET at the root", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons: { path: string }[];
    };
    for (const { path } of crons) {
      expect(UNLOCKED_ENDPOINTS, `add ${path} to UNLOCKED_ENDPOINTS`).toContain(path);
      const methods: Partial<Record<string, string>> | undefined = Object.entries(ROUTE_TABLE).find(
        ([route]) => route === path,
      )?.[1];
      expect(methods?.GET, path).toEqual(expect.any(String));
      // Vercel calls the path as written, which can't follow the base path.
      expect([...AT_HOST_ROOT], `add ${path} to AT_HOST_ROOT`).toContain(path);
    }
  });
});
