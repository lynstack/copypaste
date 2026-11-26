import { requestCookie, setCookieHeader } from "@copypaste/host/proxy";
import { COOKIE_CASES_NAME, COOKIE_HEADER_CASES, COOKIE_TO_SET } from "@copypaste/host/testing";
import { NextRequest, NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";

// @copypaste/host reads and spells cookies as Next.js does, without Next.js: each case here asks
// Next.js's own cookie code too.
const withCookie = (cookie: string | null) =>
  new NextRequest("https://copy.example/", cookie === null ? {} : { headers: { cookie } });

describe("a request's cookie, as Next.js reads it", () => {
  it.each(COOKIE_HEADER_CASES)("%s", (_case, header, expected) => {
    const request = withCookie(header);
    expect(request.cookies.get(COOKIE_CASES_NAME)?.value).toBe(expected);
    expect(requestCookie(request, COOKIE_CASES_NAME)).toBe(expected);
  });
});

describe("a cookie to set, as Next.js spells it", () => {
  it.each([true, false])("spells it the same, Secure and HttpOnly %s", (flag) => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 29, 12) });
    const cookie = { ...COOKIE_TO_SET, secure: flag, httpOnly: flag };
    const response = NextResponse.next();
    response.cookies.set(cookie);
    expect(setCookieHeader(cookie, Date.now())).toBe(response.headers.get("set-cookie"));
  });
});
