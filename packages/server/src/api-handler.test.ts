import { API_PATHS } from "@copypaste/core/paths";
import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { describe, expect, it, vi } from "vitest";
import { createApiHandler } from "./api-handler.ts";
import { AT_HOST_ROOT, ROUTE_TABLE } from "./api-route-template.ts";
import { createApiRoutes } from "./api-routes.ts";
import { testDeps } from "./test/test-deps.ts";

type ApiRoutes = ReturnType<typeof createApiRoutes>;

/** Routes responding with their own name and the params they were given. */
const routes = new Proxy({} as ApiRoutes, {
  get: (_, name) => async (_req: Request, ctx?: { params: Promise<Record<string, string>> }) =>
    Response.json({ name, params: (await ctx?.params) ?? null }),
});

const send = (path: string, method = "GET", basePath?: string) =>
  createApiHandler(
    routes,
    basePath === undefined ? {} : { basePath },
  )(new Request(`http://test${path}`, { method }));

describe("the API's handler", () => {
  // [method, path, route, params]
  const CASES: [string, string, string, Record<string, string>][] = [
    ["GET", "/api/clip", "getClip", {}],
    ["PUT", "/api/clip", "saveClip", {}],
    ["DELETE", "/api/clip", "removeClip", {}],
    ["POST", "/api/clip/extend", "changeClipExpiry", {}],
    ["POST", "/api/clip/files", "startFileUpload", {}],
    ["GET", "/api/clip/files/f1", "getFileUrl", { fileId: "f1" }],
    ["POST", "/api/clip/files/f1", "confirmFileUpload", { fileId: "f1" }],
    ["DELETE", "/api/clip/files/f1", "removeFile", { fileId: "f1" }],
    ["POST", "/api/clip/reveal", "revealClip", {}],
    ["POST", "/api/clip/realtime", "grantRealtimeAccess", {}],
    ["POST", "/api/clip/key-slots", "addKeySlot", {}],
    ["POST", "/api/clip/key", "rekeyClip", {}],
    ["GET", "/api/clip/links", "listClipLinks", {}],
    ["POST", "/api/clip/links", "addClipLink", {}],
    ["DELETE", "/api/clip/links/l1", "removeClipLink", { linkId: "l1" }],
    ["GET", "/api/clip/by-link", "getClipByLink", {}],
    ["POST", "/api/clip/by-link/realtime", "grantRealtimeByLink", {}],
    ["GET", "/api/clip/by-link/files/f1", "getFileUrlByLink", { fileId: "f1" }],
    ["GET", "/api/clip/by-link/inbox", "getInboxByLink", {}],
    ["POST", "/api/clip/by-link/entries", "sendEntryByLink", {}],
    ["GET", "/api/clip/entries", "listClipEntries", {}],
    ["DELETE", "/api/clip/entries", "dropClipEntries", {}],
    ["GET", "/api/settings", "getSiteSettings", {}],
    ["GET", "/api/cron/cleanup", "runCleanup", {}],
    ["GET", "/api/health", "checkHealth", {}],
  ];

  it("has a case for every route and method of the table", () => {
    const table = Object.values(ROUTE_TABLE).flatMap((methods) => Object.values(methods));
    expect(CASES.map(([, , name]) => name).sort()).toEqual([...table].sort());
  });

  it("serves each route below the base path at a path or within a folder the rewrites send on", () => {
    const below = Object.keys(ROUTE_TABLE).filter(
      (route) => !(AT_HOST_ROOT as ReadonlySet<string>).has(route),
    );
    const sent = (route: string) =>
      Object.values(API_PATHS).some((path) =>
        path.endsWith("/") ? route.startsWith(path) : route === path,
      );
    for (const route of below) expect(sent(route), route).toBe(true);
  });

  it.each(CASES)("runs %s %s as %s, with its params", async (method, path, name, params) => {
    const res = await send(path, method);
    expect(await res.json()).toEqual({ name, params });
  });

  it("decodes a param as the browser encoded it", async () => {
    const res = await send("/api/clip/files/M%C3%A9o");
    expect((await res.json()).params).toEqual({ fileId: "Méo" });
  });

  it.each([
    "/api/clip/",
    "/api/clip/files/",
    "/api/clip/nope",
    "/api/clip/files/%E0%A4%A",
    // A clip's name is never in a path: neither the routes it once was nor the clip's own.
    "/api/clips/my-clip",
    "/api/clip/my-clip",
    "/clip",
  ])("answers 404 for %s, which no route has", async (path) => {
    const res = await send(path);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("answers 405 for a method the route doesn't take, naming those it does", async () => {
    const res = await send("/api/clip", "POST");
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, PUT, DELETE, HEAD, OPTIONS");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("serves the routes under its base path, and nothing outside it", async () => {
    const res = await send("/paste/api/clip", "GET", "/paste");
    expect(await res.json()).toEqual({ name: "getClip", params: {} });
    expect((await send("/api/clip", "GET", "/paste")).status).toBe(404);
    expect((await send("/pasted/api/clip", "GET", "/paste")).status).toBe(404);
    // As long as the base path, but another: what follows it is no route's path.
    expect((await send("/other/api/clip", "GET", "/paste")).status).toBe(404);
  });

  it("takes the base path in any case, as Next.js's rewrites send it", async () => {
    const res = await send("/PASTE/api/clip", "GET", "/paste");
    expect(await res.json()).toEqual({ name: "getClip", params: {} });
  });

  it.each([
    ["/api/cron/cleanup", "runCleanup"],
    ["/api/health", "checkHealth"],
  ])("serves %s at the host's root alone, whatever the base path", async (path, name) => {
    const res = await send(path, "GET", "/paste");
    expect(await res.json()).toEqual({ name, params: {} });
    expect((await send(`/paste${path}`, "GET", "/paste")).status).toBe(404);
  });
});

describe("the API's handler, for the methods the table doesn't name", () => {
  it("runs HEAD as GET, answering its status and headers without the body", async () => {
    const res = await send("/api/clip", "HEAD");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.text()).toBe("");
  });

  it("answers OPTIONS with the methods the route takes", async () => {
    const res = await send("/api/clip/files/f1", "OPTIONS");
    expect(res.status).toBe(204);
    expect(res.headers.get("allow")).toBe("GET, POST, DELETE, HEAD, OPTIONS");
  });

  it.each([
    ["PATCH", "/api/clip", "GET, PUT, DELETE, HEAD, OPTIONS"],
    ["HEAD", "/api/clip/reveal", "POST, OPTIONS"],
  ])("refuses %s on %s, naming what it takes", async (method, path, allow) => {
    const res = await send(path, method);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe(allow);
    expect(await res.json()).toEqual({ error: "Method not allowed" });
  });

  it("answers 404 for any method on a path no route has", async () => {
    for (const method of ["OPTIONS", "PATCH", "HEAD"]) {
      expect((await send("/api/nope", method)).status).toBe(404);
    }
  });
});

describe("the API's handler, logging a route's failure", () => {
  it("names the route by its template under the base path, never by its path", async () => {
    const log = vi.fn();
    // A database that refuses every call, so the load fails past the route's own checks.
    const routes = createApiRoutes(testDeps({ log }));
    const res = await createApiHandler(routes, { basePath: "/paste" })(
      new Request("http://test/paste/api/clip", { headers: { [CLIP_NAME_HEADER]: "secret-name" } }),
    );
    expect(res.status).toBe(500);
    expect(log).toHaveBeenCalledExactlyOnceWith("api_error", {
      error: expect.any(Error),
      request: { method: "GET", route: "/api/clip", id: null },
    });
  });
});
