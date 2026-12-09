import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_SITE_LIMITS, NO_FILES } from "@copypaste/core/limits";
import { API_PATHS, APP_ROUTES } from "@copypaste/core/paths";
import { ROUTE_TABLE } from "@copypaste/server/api";
import { createNextApi } from "@lynstack/copypaste/next/api";
import { APP_FILES_ROUTE } from "@lynstack/copypaste/next/app-files";
import { expect, it, vi } from "vitest";
import { configuredConfig } from "./configured-config";

const handleApi = createNextApi(configuredConfig);

// Outside a request Next.js has no connection to wait on.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connection: async () => {},
}));

const APP_API = path.join(import.meta.dirname, `../app${APP_ROUTES}/api`);

it("serves the API's handler from one catch-all, and the version, live sync and app files from their own", () => {
  const files = readdirSync(APP_API, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith("route.ts"),
  );
  // A path the API's handler serves reaches the catch-all; any other the rewrites send on
  // (`API_PATHS`) is a route of its own, which Next.js prerenders.
  const underApi = (route: string) => route.slice("/api/".length);
  const handled: readonly string[] = Object.keys(ROUTE_TABLE);
  const ownRoutes = Object.values(API_PATHS)
    .filter((route) => !route.endsWith("/") && !handled.includes(route))
    .map((route) => `${underApi(route)}/route.ts`);
  const routes = ["[...path]/route.ts", ...ownRoutes];
  const appFiles = `${underApi(APP_FILES_ROUTE.slice(APP_ROUTES.length))}/[file]/route.ts`;
  expect(files.sort()).toEqual([...routes, appFiles].sort());
  const methods = [
    ...readFileSync(path.join(APP_API, "[...path]/route.ts"), "utf8").matchAll(
      /handleApi as ([A-Z]+)/g,
    ),
  ].map((match) => match[1]);
  expect(methods.sort()).toEqual(["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]);
});

it("answers a request through the API's own handler", async () => {
  const res = await handleApi(new Request("http://test/api/clip/nope"));
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "Not found" });
});

it("answers the site's settings through the API's handler, from this app's limits", async () => {
  const { GET } = await import("../app/copypaste-app/api/[...path]/route");
  vi.stubEnv("CLIP_MAX_FILES", "4");
  vi.stubEnv("STORAGE_DRIVER", "s3");
  const res = await GET(new Request("http://test/api/settings"));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ limits: { ...DEFAULT_SITE_LIMITS, maxFiles: 4 } });
  // A host that names no store takes no files, whatever its limits say.
  vi.stubEnv("STORAGE_DRIVER", "");
  const without = await GET(new Request("http://test/api/settings"));
  expect(await without.json()).toEqual({ limits: { ...DEFAULT_SITE_LIMITS, maxFiles: NO_FILES } });
});
