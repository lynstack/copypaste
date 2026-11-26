import { SITE_PASS_HEADER, SITE_UNLOCK_PATH } from "@copypaste/protocol/api";
import { expect, vi } from "vitest";
import type { ShellConfig } from "../../config";
import { issuePass, UNLOCK_COOKIE, WRONG_PASSWORD_DELAY_MS } from "../../proxy/unlock-pass";
import { shellConfig } from "../shell-config";

/** A framework's adapter of the app's proxy (`decideProxy`), as `describeProxy` drives it. */
export type ProxyUnderTest = {
  /** The framework, naming the suite. */
  name: string;
  /** The adapter's proxy on `config`, taking a standard request as the framework hands it one. */
  make: (config: ShellConfig) => (request: Request) => Promise<Response>;
  /** Whether `response` lets the request go on, to the app or to the host's own. */
  passedThrough: (response: Response) => boolean;
  /** The request ID `response` says the adapter forwarded to the app; null for none. */
  forwardedId: (response: Response) => string | null;
};

export const PASSWORD = "correct horse battery";
export const SITE = "https://copy.example";
export const FILES = "https://files.example.co";

export function request(
  path: string,
  init: { cookie?: string; method?: string; body?: string } = {},
) {
  const headers = new Headers({ "accept-language": "vi-VN,vi;q=0.9" });
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.body !== undefined) headers.set("content-type", "application/x-www-form-urlencoded");
  return new Request(`${SITE}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body,
  });
}

export type Proxy = (request: Request) => Promise<Response>;

export const unlocked = () => `${UNLOCK_COOKIE}=${issuePass(PASSWORD, Date.now())}`;
export const SITE_LOCKED = { error: "Site locked", code: "siteLocked" };
export const PASSWORD_WRONG = { error: "Wrong site password", code: "sitePasswordWrong" };

/** A client that isn't a browser asking `proxy` for a pass at `path`, with `body` as it is. */
export const askPass = (proxy: Proxy, body: string, path = SITE_UNLOCK_PATH) =>
  proxy(
    new Request(`${SITE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );
export const asJson = (password: string) => JSON.stringify({ password });

/** A request carrying `pass` as a client that isn't a browser does. */
export const withPassHeader = (path: string, pass: string) =>
  new Request(`${SITE}${path}`, { headers: { [SITE_PASS_HEADER]: pass } });

/** `pending` resolved, checking it took exactly the wrong password's delay to. */
export async function expectAfterWrongPasswordDelay(pending: Promise<Response>): Promise<Response> {
  let settled = false;
  const tracked = pending.finally(() => (settled = true));
  await vi.advanceTimersByTimeAsync(WRONG_PASSWORD_DELAY_MS - 1);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  return tracked;
}

/** The proxies of an open site and of one with a password, on `adapter`. */
export function proxies(adapter: ProxyUnderTest): { open: Proxy; locked: Proxy } {
  return {
    open: adapter.make(shellConfig({ files: [FILES] })),
    locked: adapter.make(shellConfig({ files: [FILES], password: PASSWORD })),
  };
}
