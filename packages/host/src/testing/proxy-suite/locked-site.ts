import { brandStyleBySystem } from "@copypaste/ui/brand";
import { designTokens } from "@copypaste/ui/testing";
import { describe, expect, it, vi } from "vitest";
import {
  PASSWORD,
  SITE,
  FILES,
  request,
  unlocked,
  SITE_LOCKED,
  expectAfterWrongPasswordDelay,
  proxies,
  type ProxyUnderTest,
} from "./harness";
import { UNLOCKED_ENDPOINTS } from "../../proxy/app-paths";
import { PASSWORD_FIELD } from "../../proxy/lock-page";
import { issuePass, UNLOCK_COOKIE, UNLOCK_SECONDS } from "../../proxy/unlock-pass";
import { shellConfig } from "../shell-config";

/** A site with a password: the password page, the API's refusal and the form's unlock. */
export function describeLockedSite(adapter: ProxyUnderTest): void {
  const { locked } = proxies(adapter);

  describe("the proxy of a locked site", () => {
    it.each(["/", "/clip", "/_next/static/chunks/app.js", "/favicon.ico"])(
      "answers %s with only the password page, in the reader's language",
      async (path) => {
        const response = await locked(request(path));
        expect(response.status).toBe(401);
        expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
        expect(response.headers.get("cache-control")).toBe("no-store");
        const csp = response.headers.get("content-security-policy");
        expect(csp).toMatch(/^default-src 'none'/);
        expect(csp).not.toContain(FILES);
        expect(response.headers.get("permissions-policy")).toBeNull();
        expect(await response.text()).toContain('<html lang="vi">');
      },
    );

    it("answers the password page in the language a link names, over the cookie and browser", async () => {
      const response = await locked(request("/clip?lang=en", { cookie: "lang=vi" }));
      expect(response.status).toBe(401);
      expect(await response.text()).toContain('<html lang="en">');
    });

    it("refuses the API with a 401 and no data", async () => {
      const response = await locked(request("/api/clip"));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(SITE_LOCKED);
    });

    it.each(UNLOCKED_ENDPOINTS)(
      "lets %s through, with the lock's headers naming none of the app's hosts",
      async (path) => {
        const response = await locked(request(path));
        expect(adapter.passedThrough(response)).toBe(true);
        expect(response.headers.get("content-security-policy")).toMatch(/^default-src 'none'/);
        expect(response.headers.get("content-security-policy")).not.toContain(FILES);
      },
    );

    it.each(["/api/cron", "/api/cron/other", "/api/cron/cleanup/x", "/api/cron/cleanupx"])(
      "keeps %s locked: unlocked endpoints match exactly",
      async (path) => {
        const response = await locked(request(path));
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual(SITE_LOCKED);
      },
    );

    it("lets an unlocked browser through with the app's headers", async () => {
      const response = await locked(request("/clip", { cookie: unlocked() }));
      expect(adapter.passedThrough(response)).toBe(true);
      expect(response.headers.get("content-security-policy")).toContain(FILES);
    });

    it("locks a browser whose pass was signed with another password", async () => {
      const cookie = `${UNLOCK_COOKIE}=${issuePass("old password", Date.now())}`;
      expect((await locked(request("/", { cookie }))).status).toBe(401);
    });

    it("unlocks on the right password and sends the browser back where it was going", async () => {
      vi.useFakeTimers({ now: Date.UTC(2026, 10, 29, 12) });
      const body = new URLSearchParams({ [PASSWORD_FIELD]: PASSWORD }).toString();
      const response = await locked(request("/clip?x=1", { method: "POST", body }));
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(`${SITE}/clip?x=1`);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const cookie = response.headers.get("set-cookie") ?? "";
      expect(cookie).toMatch(new RegExp(`^${UNLOCK_COOKIE}=`));
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/Secure/i);
      expect(cookie).toMatch(/SameSite=lax/i);
      expect(cookie).toMatch(/; Path=\/(;|$)/i);
      expect(cookie).toContain(`; Max-Age=${UNLOCK_SECONDS};`);
      expect(cookie).toContain(
        `; Expires=${new Date(Date.UTC(2026, 10, 29, 12) + UNLOCK_SECONDS * 1000).toUTCString()};`,
      );
      const pass = cookie.split(";")[0] ?? "";
      expect(adapter.passedThrough(await locked(request("/clip", { cookie: pass })))).toBe(true);
    });

    it("sets the pass without Secure on a site served over plain HTTP", async () => {
      const response = await locked(
        new Request("http://localhost:27100/clip", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ [PASSWORD_FIELD]: PASSWORD }).toString(),
        }),
      );
      expect(response.status).toBe(303);
      const cookie = response.headers.get("set-cookie") ?? "";
      expect(cookie).toMatch(new RegExp(`^${UNLOCK_COOKIE}=`));
      expect(cookie).not.toMatch(/Secure/i);
    });

    it("unlocks on a form whose type names its charset", async () => {
      const response = await locked(
        new Request(`${SITE}/clip`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8" },
          body: new URLSearchParams({ [PASSWORD_FIELD]: PASSWORD }).toString(),
        }),
      );
      expect(response.status).toBe(303);
      expect(response.headers.get("set-cookie")).toMatch(new RegExp(`^${UNLOCK_COOKIE}=`));
    });

    it("answers a wrong password after a delay, saying it was wrong", async () => {
      vi.useFakeTimers();
      const body = new URLSearchParams({ [PASSWORD_FIELD]: "guess" }).toString();
      const response = await expectAfterWrongPasswordDelay(
        locked(request("/", { method: "POST", body })),
      );
      expect(response.status).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await response.text()).toContain('role="alert"');
    });

    it.each([
      ["en", "a site that sets no language", undefined],
      ["vi", "a site in Vietnamese", "vi"],
    ] as const)(
      "answers the password page in %s to a browser %s doesn't speak, on %s",
      async (lang, _, defaultLocale) => {
        vi.useFakeTimers();
        const site = adapter.make(
          shellConfig({ files: [FILES], password: PASSWORD, client: { defaultLocale } }),
        );
        const french = (init: RequestInit = {}) =>
          new Request(`${SITE}/clip`, {
            ...init,
            headers: { "accept-language": "fr-FR", ...init.headers },
          });
        expect(await (await site(french())).text()).toContain(`<html lang="${lang}">`);
        const body = new URLSearchParams({ [PASSWORD_FIELD]: "guess" }).toString();
        const wrong = french({
          method: "POST",
          body,
          headers: { "content-type": "application/x-www-form-urlencoded" },
        });
        const response = await expectAfterWrongPasswordDelay(site(wrong));
        expect(await response.text()).toContain(`<html lang="${lang}">`);
      },
    );

    it("draws the password page, a wrong attempt's too, in the site's brand", async () => {
      vi.useFakeTimers();
      // Any two colors: those of the other theme, which the page draws nowhere else.
      const tokens = designTokens();
      const brand = {
        light: { primary: tokens.dark.primary ?? "", primaryForeground: tokens.dark.card ?? "" },
        dark: { primary: tokens.light.primary ?? "", primaryForeground: tokens.light.card ?? "" },
      };
      const site = adapter.make(shellConfig({ files: [FILES], password: PASSWORD, brand }));
      const style = `${brandStyleBySystem(brand)}</style>`;
      expect(style).toMatch(/^@media/);
      expect(await (await site(request("/"))).text()).toContain(style);
      const body = new URLSearchParams({ [PASSWORD_FIELD]: "guess" }).toString();
      const wrong = await expectAfterWrongPasswordDelay(
        site(request("/", { method: "POST", body })),
      );
      expect(await wrong.text()).toContain(style);
    });

    it("answers a form naming no password as a wrong one, after the delay", async () => {
      vi.useFakeTimers();
      const body = new URLSearchParams({ other: PASSWORD }).toString();
      const response = await expectAfterWrongPasswordDelay(
        locked(request("/", { method: "POST", body })),
      );
      expect(response.status).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await response.text()).toContain('role="alert"');
    });

    it.each([
      ["a POST of text", { method: "POST", body: PASSWORD }],
      ["a POST naming no type", { method: "POST", body: new TextEncoder().encode(PASSWORD) }],
      [
        "a form sent by PUT",
        {
          method: "PUT",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ [PASSWORD_FIELD]: PASSWORD }).toString(),
        },
      ],
    ])("answers %s with the password page at once, as no attempt", async (_case, init) => {
      vi.useFakeTimers();
      const response = await locked(new Request(`${SITE}/clip`, init));
      expect(response.status).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
      const page = await response.text();
      expect(page).toContain(`name="${PASSWORD_FIELD}"`);
      expect(page).not.toContain('role="alert"');
    });

    it("keeps the API locked to a POST that isn't the password form", async () => {
      const response = await locked(
        new Request(`${SITE}/api/clip/reveal`, { method: "POST", body: "{}" }),
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(SITE_LOCKED);
    });
  });
}
