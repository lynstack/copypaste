import { existsSync, readdirSync } from "node:fs";
import { API_PATHS, APP_PATHS, APP_ROUTES, NON_PAGE_PATHS } from "@copypaste/core/paths";
import { serve } from "@copypaste/next/testing";
import { expect, it } from "vitest";

it("leaves alone everything the root of app/ and public/ serves besides pages", () => {
  // global-error is no route of its own. A route group's folders are the host's own pages, which
  // the app's take at the root; its files are served at the root, but for its page's own files.
  const isRouteGroup = (name: string) => name.startsWith("(") && name.endsWith(")");
  const PAGE_FILES = /^(?:layout|page|template|loading|error|not-found|default)\.tsx?$/;
  const entries = (dir: string) => readdirSync(dir, { withFileTypes: true });
  const served = ["app", "public"]
    .filter((dir) => existsSync(dir))
    .flatMap((dir) =>
      entries(dir).flatMap((entry) =>
        isRouteGroup(entry.name)
          ? entries(`${dir}/${entry.name}`).filter((inner) => inner.isFile())
          : [entry],
      ),
    )
    .filter((entry) => entry.name !== "global-error.tsx" && !PAGE_FILES.test(entry.name))
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name));
  expect(served.length).toBeGreaterThan(0);
  for (const path of served) {
    // A metadata route (robots.ts) is served under another name: list that name instead.
    expect(NON_PAGE_PATHS, `add "${path}" to NON_PAGE_PATHS`).toContain(path);
    const url = path.endsWith("/") ? `/${path}x` : `/${path}`;
    expect(serve({ path: url })).toBe(url);
    // Below the path the app is mounted under, the app's own files reach their route; the rest
    // (its API's folder but for its routes, checked below) are left, never taken for a clip.
    const own = (APP_PATHS as readonly string[]).includes(path) && !path.endsWith("/");
    const below = own ? url : `/paste${url}`;
    expect(serve({ path: `/paste${url}` }, {}, "/paste"), url).toBe(below);
  }
  for (const route of Object.values(API_PATHS)) {
    const url = route.endsWith("/") ? `${route}x` : route;
    expect(serve({ path: `/paste${url}` }, {}, "/paste"), url).toBe(`${APP_ROUTES}${url}`);
  }
});
