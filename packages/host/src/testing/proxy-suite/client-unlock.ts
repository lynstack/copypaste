import { SITE_UNLOCK_PATH } from "@copypaste/protocol/api";
import { describe, expect, it, vi } from "vitest";
import {
  PASSWORD,
  request,
  SITE_LOCKED,
  PASSWORD_WRONG,
  askPass,
  asJson,
  withPassHeader,
  expectAfterWrongPasswordDelay,
  proxies,
  type ProxyUnderTest,
} from "./harness";
import { PASSWORD_FIELD } from "../../proxy/lock-page";
import { isPassValid, issuePass, UNLOCK_COOKIE } from "../../proxy/unlock-pass";

/** The unlock for clients that aren't browsers, and the one password check both ways share. */
export function describeClientUnlock(adapter: ProxyUnderTest): void {
  const { open, locked } = proxies(adapter);

  describe("the proxy's unlock for clients that aren't browsers", () => {
    it("trades the right password for a pass, which then opens the API in its header", async () => {
      const response = await askPass(locked, asJson(PASSWORD));
      expect(response.status).toBe(200);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = (await response.json()) as { locked: true; pass: string };
      expect(body).toEqual({ locked: true, pass: expect.any(String) });
      expect(isPassValid(PASSWORD, body.pass, Date.now())).toBe(true);
      expect(adapter.passedThrough(await locked(withPassHeader("/api/clip", body.pass)))).toBe(
        true,
      );
    });

    it("refuses a wrong password after the delay, as sitePasswordWrong", async () => {
      vi.useFakeTimers();
      const response = await expectAfterWrongPasswordDelay(askPass(locked, asJson("guess")));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(PASSWORD_WRONG);
    });

    it.each(["", "not json", "{}", asJson(""), JSON.stringify({ password: 1 })])(
      "answers %j, which names no password, with a 400",
      async (body) => {
        const response = await askPass(locked, body);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "Invalid site unlock request" });
      },
    );

    it("says a site with no password is open, to any body", async () => {
      for (const body of [asJson("anything"), "not json"]) {
        const response = await askPass(open, body);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ locked: false });
      }
    });

    it("keeps the path locked to anything but a POST", async () => {
      const response = await locked(request(SITE_UNLOCK_PATH));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(SITE_LOCKED);
    });

    it.each([
      ["a pass of another password", issuePass("old password", Date.now())],
      ["an expired pass", issuePass(PASSWORD, 0)],
      ["no pass", "garbage"],
    ])("keeps the API locked to %s in the header", async (_, pass) => {
      const response = await locked(withPassHeader("/api/clip", pass));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(SITE_LOCKED);
    });

    it("opens a page to a pass in the header too, over a stale cookie", async () => {
      const stale = `${UNLOCK_COOKIE}=${issuePass("old password", Date.now())}`;
      const asked = withPassHeader("/clip", issuePass(PASSWORD, Date.now()));
      asked.headers.set("cookie", stale);
      expect(adapter.passedThrough(await locked(asked))).toBe(true);
    });
  });

  // The lock page's form and the API's unlock check one password one way (`attemptUnlock`).
  describe.each([
    {
      way: "the lock page's form",
      ask: (attempt: string) =>
        locked(
          request("/", {
            method: "POST",
            body: new URLSearchParams({ [PASSWORD_FIELD]: attempt }).toString(),
          }),
        ),
      unlocked: 303,
    },
    {
      way: "the API's unlock",
      ask: (attempt: string) => askPass(locked, asJson(attempt)),
      unlocked: 200,
    },
  ])("$way", ({ ask, unlocked: unlockedStatus }) => {
    it("unlocks on the exact password at once", async () => {
      vi.useFakeTimers();
      expect((await ask(PASSWORD)).status).toBe(unlockedStatus);
    });

    it.each([`${PASSWORD} `, PASSWORD.toUpperCase()])(
      "refuses %j after the delay",
      async (attempt) => {
        vi.useFakeTimers();
        expect((await expectAfterWrongPasswordDelay(ask(attempt))).status).toBe(401);
      },
    );
  });
}
