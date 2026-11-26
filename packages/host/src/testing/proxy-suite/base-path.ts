import { SITE_UNLOCK_PATH } from "@copypaste/protocol/api";
import { describe, expect, it } from "vitest";
import {
  PASSWORD,
  SITE,
  FILES,
  request,
  unlocked,
  SITE_LOCKED,
  askPass,
  asJson,
  type ProxyUnderTest,
} from "./harness";
import { UNLOCKED_ENDPOINTS } from "../../proxy/app-paths";
import { PASSWORD_FIELD } from "../../proxy/lock-page";
import { shellConfig } from "../shell-config";

/** A locked site mounted under a base path: whose each path is, and the canonical spelling. */
export function describeBasePath(adapter: ProxyUnderTest): void {
  describe("the proxy of a locked site mounted under a base path", () => {
    const mounted = adapter.make(
      shellConfig({ files: [FILES], password: PASSWORD, client: { basePath: "/paste" } }),
    );

    it("refuses the API below the base path in any case with a 401", async () => {
      const response = await mounted(request("/paste/API/clip"));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(SITE_LOCKED);
    });

    it("refuses the API below the base path with a 401, and answers a page with the lock page", async () => {
      const api = await mounted(request("/paste/api/clip"));
      expect(api.status).toBe(401);
      expect(await api.json()).toEqual(SITE_LOCKED);
      const page = await mounted(request("/paste/clip"));
      expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    });

    it.each([
      ["/PASTE/My-Clip?x=1", "/paste/My-Clip?x=1"],
      ["/Paste", "/paste"],
      ["/pAste/api/clip", "/paste/api/clip"],
    ])(
      "sends %s, whose base path Next.js's rewrites match in any case, to %s, where the pass is",
      async (path, canonical) => {
        const response = await mounted(request(path, { cookie: unlocked() }));
        expect(response.status).toBe(308);
        expect(response.headers.get("location")).toBe(`${SITE}${canonical}`);
      },
    );

    it("keeps the case of what follows the base path, which is a clip's name", async () => {
      const response = await mounted(request("/paste/My-Clip", { cookie: unlocked() }));
      expect(adapter.passedThrough(response)).toBe(true);
    });

    it.each(UNLOCKED_ENDPOINTS)(
      "lets %s through at the host's root, the address its scheduler calls",
      async (endpoint) => {
        const response = await mounted(request(endpoint));
        expect(adapter.passedThrough(response)).toBe(true);
        expect(response.headers.get("content-security-policy")).toMatch(/^default-src 'none'/);
        const below = await mounted(request(`/paste${endpoint}`));
        expect(below.status).toBe(401);
        expect(await below.json()).toEqual(SITE_LOCKED);
      },
    );

    it("answers the unlock below the base path, and leaves the root's to the host", async () => {
      const below = await askPass(mounted, asJson(PASSWORD), `/paste${SITE_UNLOCK_PATH}`);
      expect(below.status).toBe(200);
      expect(await below.json()).toEqual({ locked: true, pass: expect.any(String) });
      expect(adapter.passedThrough(await askPass(mounted, asJson(PASSWORD)))).toBe(true);
    });

    it("scopes the pass to the app's pages, so the host's own pages never receive it", async () => {
      const body = new URLSearchParams({ [PASSWORD_FIELD]: PASSWORD }).toString();
      const response = await mounted(request("/paste/clip", { method: "POST", body }));
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(`${SITE}/paste/clip`);
      expect(response.headers.get("set-cookie")).toMatch(/; Path=\/paste(;|$)/i);
    });

    it.each([
      "/_next/static/chunks/app.js",
      "/",
      "/about",
      "/pasted",
      "/enter",
      "/apis",
      "/api/auth",
      "/en",
      "/vi/about",
      "/api/clip",
      "/api/version",
    ])("leaves the host's %s to the host, without the lock or the app's headers", async (path) => {
      const response = await mounted(request(path));
      expect(adapter.passedThrough(response)).toBe(true);
      expect(response.headers.get("content-security-policy")).toBeNull();
      expect(response.headers.get("x-request-id")).toBeNull();
    });

    it.each([
      "/copypaste-app/en",
      "/copypaste-app/vi/clip",
      "/CopyPaste-App/en/clip",
      "/copypaste-app/api/clip",
      "/copypaste-app/api/live-sync",
      "/copypaste-app/api/app-files/icon-192.png",
      "/%63opypaste-app/api/version",
      "/copypaste-app%2Fapi%2Fversion",
    ])("answers %s, a route only the rewrites may reach, with a 404", async (path) => {
      for (const cookie of [undefined, unlocked()]) {
        const response = await mounted(request(path, { cookie }));
        expect(response.status).toBe(404);
        expect(response.headers.get("content-security-policy")).toContain(FILES);
      }
    });
  });

  describe("the proxy of an open site mounted under a base path", () => {
    const mounted = adapter.make(shellConfig({ files: [FILES], client: { basePath: "/paste" } }));

    it("sets the app's headers below the base path and leaves the host's pages alone", async () => {
      const app = await mounted(request("/paste/clip"));
      expect(app.headers.get("content-security-policy")).toContain(FILES);
      const host = await mounted(request("/about"));
      expect(adapter.passedThrough(host)).toBe(true);
      expect(host.headers.get("content-security-policy")).toBeNull();
    });

    it("answers a route the rewrites reach with a 404 when asked for directly", async () => {
      expect((await mounted(request("/copypaste-app/en/clip"))).status).toBe(404);
    });
  });
}
