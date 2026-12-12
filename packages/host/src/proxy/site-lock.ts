import { API_FOLDER } from "@copypaste/core/paths";
import { REFUSALS } from "@copypaste/core/refusals";
import { SITE_UNLOCK_PATH } from "@copypaste/protocol/api";
import { defaultLocaleOf, siteRoot } from "@copypaste/react/shared/config";
import { LOCALE_COOKIE, LOCALE_PARAM, pickLocale, type Locale } from "@copypaste/react/shared/i18n";
import type { BrandTokens } from "@copypaste/ui/brand";
import type { PathOwner } from "./app-paths";
import { clientUnlock } from "./client-unlock";
import { requestCookie, setCookieHeader } from "./cookies";
import { lockPage, PASSWORD_FIELD } from "./lock-page";
import { LOCKED_HEADERS } from "./security-headers";
import { attemptUnlock, presentsValidPass, UNLOCK_COOKIE, UNLOCK_SECONDS } from "./unlock-pass";
import type { ShellConfig } from "../config";

/**
 * What the site lock makes of a request (`siteLock`):
 * - `open`: no lock applies; the request goes on with the app's own headers;
 * - `pass`: it goes on, but with `headers` in place of the app's;
 * - `answer`: `response` is the request's response; the app is never reached.
 */
export type SiteLockVerdict =
  | { kind: "open" }
  | { kind: "pass"; headers: Record<string, string> }
  | { kind: "answer"; response: Response };

const answer = (response: Response): SiteLockVerdict => ({ kind: "answer", response });

/**
 * With a site password (`config.password`), what a request without a valid pass (the unlock
 * cookie, or `SITE_PASS_HEADER`) gets instead of the app (`place` "app"): the password page, or a
 * 401 from the API. A POST to `SITE_UNLOCK_PATH` gets `clientUnlock`'s response, locked or not. An
 * unlocked endpoint (`place` "endpoint", whose caller can't hold a pass and which checks its own
 * secret) still passes, but with the lock's headers, whose CSP names none of the app's hosts. A
 * form-encoded POST to any other path is an unlock attempt: the right password gets a 303 to the
 * same address with the unlock cookie, a wrong one the locked response after
 * `WRONG_PASSWORD_DELAY_MS`. Without a password, or with a valid pass, `open`.
 */
export async function siteLock(
  config: ShellConfig,
  request: Request,
  place: Extract<PathOwner, { owner: "endpoint" | "app" }>,
): Promise<SiteLockVerdict> {
  const password = config.password();
  const asksForPass =
    place.owner === "app" && place.below === SITE_UNLOCK_PATH && request.method === "POST";
  if (asksForPass) return answer(await clientUnlock(request, password));
  const isOpen = password === null || presentsValidPass(request, password);
  if (isOpen) return { kind: "open" };
  if (place.owner === "endpoint") return { kind: "pass", headers: LOCKED_HEADERS };

  const client = config.client();
  const page = {
    below: place.below,
    defaultLocale: defaultLocaleOf(client),
    brand: config.site.brand?.() ?? {},
  };
  if (request.method === "POST" && isFormPost(request)) {
    return answer(await tryUnlock(request, password, client.basePath, page));
  }
  return answer(locked(request, page, false));
}

/**
 * What a locked request asks for: `below`, past the base path, on a site in `defaultLocale` and
 * `brand`.
 */
type LockedPage = { below: string; defaultLocale: Locale; brand: BrandTokens };

const isFormPost = (request: Request) =>
  request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded") ?? false;

async function tryUnlock(
  request: Request,
  password: string,
  basePath: string,
  page: LockedPage,
): Promise<Response> {
  const attempt = (await request.formData().catch(() => null))?.get(PASSWORD_FIELD);
  const pass = await attemptUnlock(password, typeof attempt === "string" ? attempt : "");
  if (pass === null) return locked(request, page, true);
  const cookie = setCookieHeader(
    {
      name: UNLOCK_COOKIE,
      value: pass,
      httpOnly: true,
      secure: new URL(request.url).protocol === "https:",
      sameSite: "lax",
      // The app's pages alone: a host's own pages beside it never receive the pass.
      path: siteRoot(basePath),
      maxAge: UNLOCK_SECONDS,
    },
    Date.now(),
  );
  // 303 turns the POST into a GET of the address the visitor asked for.
  return new Response(null, {
    status: 303,
    headers: { Location: request.url, "Set-Cookie": cookie, "Cache-Control": "no-store" },
  });
}

/** The locked response to a request for `page`, in its reader's language. */
function locked(
  request: Request,
  { below, defaultLocale, brand }: LockedPage,
  wrongAttempt: boolean,
): Response {
  // In any case, as the API's rewrites match it; any path in its folder gets the API's refusal.
  if (below.toLowerCase().startsWith(`/${API_FOLDER}`)) {
    const { status, error } = REFUSALS.siteLocked;
    return Response.json({ error, code: "siteLocked" }, { status, headers: LOCKED_HEADERS });
  }
  const locale = pickLocale(
    {
      query: new URL(request.url).searchParams.get(LOCALE_PARAM),
      cookie: requestCookie(request, LOCALE_COOKIE),
      acceptLanguage: request.headers.get("accept-language"),
    },
    defaultLocale,
  );
  return new Response(lockPage(locale, wrongAttempt, brand), {
    status: 401,
    headers: { ...LOCKED_HEADERS, "Content-Type": "text/html; charset=utf-8" },
  });
}
