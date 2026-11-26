import { describe, expect, it, vi } from "vitest";
import { SITE, FILES, request, proxies, type ProxyUnderTest } from "./harness";

/** An open site: what goes through, with which headers and which request ID. */
export function describeOpenSite(adapter: ProxyUnderTest): void {
  const { open, locked } = proxies(adapter);

  describe("the proxy of an open site", () => {
    it("lets every request through with the app's security headers", async () => {
      const response = await open(request("/clip"));
      expect(adapter.passedThrough(response)).toBe(true);
      expect(response.headers.get("content-security-policy")).toContain(
        `connect-src 'self' ${FILES}`,
      );
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("permissions-policy")).toBe(
        "camera=(), microphone=(), geolocation=()",
      );
    });

    it.each([
      ["development", true],
      ["production", false],
    ])("lets scripts eval only under the dev server: %s", async (mode, evals) => {
      vi.stubEnv("NODE_ENV", mode);
      const csp = (await open(request("/clip"))).headers.get("content-security-policy");
      expect(csp?.includes("'unsafe-eval'")).toBe(evals);
      expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    });

    it("answers a route the rewrites reach with a 404 when asked for directly", async () => {
      const response = await open(request("/copypaste-app/en/clip"));
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("Not found");
      expect(response.headers.get("content-security-policy")).toContain(FILES);
    });
  });

  describe("the proxy's request ID", () => {
    it("gives the app and the client the same new ID", async () => {
      vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");
      const response = await open(request("/clip"));
      expect(response.headers.get("x-request-id")).toBe("00000000-0000-4000-8000-000000000001");
      expect(adapter.forwardedId(response)).toBe("00000000-0000-4000-8000-000000000001");
    });

    it("keeps the ID the host gave the request", async () => {
      const incoming = new Request(`${SITE}/api/clip`, {
        headers: { "x-vercel-id": "fra1::abc-1700-x" },
      });
      const response = await open(incoming);
      expect(response.headers.get("x-request-id")).toBe("fra1::abc-1700-x");
      expect(adapter.forwardedId(response)).toBe("fra1::abc-1700-x");
    });

    it("names a locked request and an unlocked endpoint too", async () => {
      vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000002");
      const refused = await locked(request("/api/clip"));
      expect(refused.headers.get("x-request-id")).toBe("00000000-0000-4000-8000-000000000002");
      const cron = await locked(request("/api/cron/cleanup"));
      expect(cron.headers.get("x-request-id")).toBe("00000000-0000-4000-8000-000000000002");
      expect(adapter.forwardedId(cron)).toBe("00000000-0000-4000-8000-000000000002");
    });
  });
}
