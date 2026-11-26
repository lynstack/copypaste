import { describe, expect, it } from "vitest";
import { requestCookie, setCookieHeader } from "./cookies";
import { COOKIE_CASES_NAME, COOKIE_HEADER_CASES } from "../testing/cookie-cases";

const withCookie = (cookie: string | null) =>
  new Request("https://copy.example/", cookie === null ? {} : { headers: { cookie } });

describe("a request's cookie", () => {
  it.each(COOKIE_HEADER_CASES)("%s", (_case, header, expected) => {
    expect(requestCookie(withCookie(header), COOKIE_CASES_NAME)).toBe(expected);
  });
});

describe("a cookie to set", () => {
  const cookie = {
    name: "site_unlock",
    value: "123.sig",
    path: "/paste",
    maxAge: 60,
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
  };
  const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);

  it("spells every attribute, expiring maxAge seconds from now", () => {
    expect(setCookieHeader(cookie, NOW)).toBe(
      "site_unlock=123.sig; Path=/paste; Expires=Sun, 29 Nov 2026 12:01:00 GMT; Max-Age=60; " +
        "Secure; HttpOnly; SameSite=lax",
    );
  });

  it("leaves out Secure and HttpOnly when not asked for, and encodes the value", () => {
    expect(
      setCookieHeader({ ...cookie, value: "a b;c", secure: false, httpOnly: false }, NOW),
    ).toBe(
      "site_unlock=a%20b%3Bc; Path=/paste; Expires=Sun, 29 Nov 2026 12:01:00 GMT; Max-Age=60; SameSite=lax",
    );
  });
});
