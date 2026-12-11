import { describe, expect, it, vi } from "vitest";
import { appSecurityHeaders, exactOrigin, LOCKED_HEADERS } from "./security-headers";
import type { ShellConfig } from "../config";
import { shellConfig } from "../testing/shell-config";

const connectSrc = (config: ShellConfig) =>
  /connect-src ([^;]+)/.exec(
    appSecurityHeaders(config, false)["Content-Security-Policy"] ?? "",
  )?.[1];

const COPYPASTE = { realtimeDriver: "copypaste", realtimeUrl: "wss://realtime.example.co" };

describe("appSecurityHeaders", () => {
  it("sends the whole policy, each directive as it is", () => {
    const config = shellConfig({ client: COPYPASTE, files: ["https://files.example.co"] });
    expect(appSecurityHeaders(config, false)).toEqual({
      "Content-Security-Policy": [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' blob: data:",
        "font-src 'self'",
        "connect-src 'self' wss://realtime.example.co https://files.example.co",
        "frame-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join("; "),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
  });

  it("lets the dev server's scripts eval, and nothing else change", () => {
    const config = shellConfig({ client: COPYPASTE });
    expect(appSecurityHeaders(config, true)["Content-Security-Policy"]).toBe(
      appSecurityHeaders(config, false)["Content-Security-Policy"]?.replace(
        "script-src 'self' 'unsafe-inline'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      ),
    );
  });
});

describe("the CSP's realtime origins", () => {
  it.each([
    ["unset", {}],
    ["empty", { realtimeDriver: "" }],
    ["none", { realtimeDriver: "none" }],
  ])("allow none when the driver is %s, whatever project the database is in", (_, driver) => {
    const log = vi.fn();
    const client = { ...driver, supabaseUrl: "https://p.supabase.co" };
    expect(connectSrc(shellConfig({ client, log }))).toBe("'self'");
    expect(log).not.toHaveBeenCalled();
  });

  it("allow the Supabase project by its origin alone", () => {
    const client = { realtimeDriver: "supabase", supabaseUrl: "https://p.supabase.co/ *" };
    const config = shellConfig({ client });
    expect(connectSrc(config)).toBe("'self' https://p.supabase.co wss://p.supabase.co");
  });

  it("allow none, with no error, when the Supabase project is unset", () => {
    const log = vi.fn();
    expect(connectSrc(shellConfig({ client: { realtimeDriver: "supabase" }, log }))).toBe("'self'");
    expect(log).not.toHaveBeenCalled();
  });

  it("allow our realtime server's websocket alone on the copypaste driver", () => {
    const config = shellConfig({ client: { ...COPYPASTE, supabaseUrl: "https://p.supabase.co" } });
    expect(connectSrc(config)).toBe("'self' wss://realtime.example.co");
  });

  it.each([
    ["supabase", { supabaseUrl: "not a url" }, "The Supabase URL must be an http:// or https://"],
    [
      "copypaste",
      { realtimeUrl: "wss://realtime.example.co/ *" },
      "must be a ws:// or wss:// origin",
    ],
    ["copypaste", { realtimeUrl: "" }, "Missing the realtime server's URL"],
    ["pusher-csp-test", {}, "The realtime driver must be one of supabase, copypaste, none"],
  ])("allow none for driver %j at %j, and say why once", (driver, urls, why) => {
    const log = vi.fn();
    const config = shellConfig({ client: { realtimeDriver: driver, ...urls }, log });
    expect(connectSrc(config)).toBe("'self'");
    expect(connectSrc(config)).toBe("'self'");
    expect(log.mock.calls).toEqual([
      [
        "csp_config_error",
        { error: expect.objectContaining({ message: expect.stringContaining(why) }) },
      ],
    ]);
  });

  it.each([
    "wss://*",
    "wss://*.example.co",
    "wss://realtime.example.co;frame-src",
    "ws://a b.example",
  ])("allow no host for %j, rather than what it would widen the policy to", (realtimeUrl) => {
    const config = shellConfig({ client: { realtimeDriver: "copypaste", realtimeUrl } });
    expect(connectSrc(config)).toBe("'self'");
  });
});

describe("the CSP's file origins", () => {
  it("allow none, with no error, on a host that runs without a file store", () => {
    const log = vi.fn();
    expect(connectSrc(shellConfig({ files: [], log }))).toBe("'self'");
    expect(log).not.toHaveBeenCalled();
  });

  it("name an origin the realtime host names already once", () => {
    const config = shellConfig({
      client: { realtimeDriver: "supabase", supabaseUrl: "https://p.supabase.co" },
      files: ["https://p.supabase.co"],
    });
    expect(connectSrc(config)).toBe("'self' https://p.supabase.co wss://p.supabase.co");
  });

  it("allow none when the store's settings can't make one, keeping the realtime host", () => {
    const log = vi.fn();
    const config = shellConfig({
      client: COPYPASTE,
      files: () => {
        throw new Error("Missing FILES_CSP_TEST");
      },
      log,
    });
    expect(connectSrc(config)).toBe("'self' wss://realtime.example.co");
    expect(log.mock.calls).toEqual([
      ["csp_config_error", { error: new Error("Missing FILES_CSP_TEST") }],
    ]);
  });

  it("allow none when the host's config gives what isn't a bare origin", () => {
    const config = shellConfig({ files: ["https://files.example.test https://evil.example"] });
    expect(connectSrc(config)).toBe("'self'");
  });
});

describe("exactOrigin", () => {
  it.each([
    "https://files.example.test/path",
    "https://files.example.test https://evil.example",
    "https://evil.example; img-src *",
    "https://evil.example;",
    "files.example.test",
  ])("refuses %j, which a host's config could give", (origin) => {
    expect(() => exactOrigin(origin)).toThrow("is not a bare origin");
  });

  it("keeps a bare origin as it is", () => {
    expect(exactOrigin("http://127.0.0.1:54321")).toBe("http://127.0.0.1:54321");
  });
});

describe("LOCKED_HEADERS", () => {
  it("name none of the app's hosts, and keep the page out of search", () => {
    expect(LOCKED_HEADERS).toEqual({
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    });
  });
});
