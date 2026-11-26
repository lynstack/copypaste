import { createHmac, scryptSync } from "node:crypto";
import { SITE_PASS_HEADER } from "@copypaste/protocol/api";
import { sameSecret } from "@copypaste/protocol/secret";
import { requestCookie } from "./cookies";

/** The cookie that proves a browser entered the site password. */
export const UNLOCK_COOKIE = "site_unlock";
/** How long a pass, and the cookie holding it, lasts: 30 days. */
export const UNLOCK_SECONDS = 30 * 24 * 60 * 60;

let derived: { password: string; key: Buffer } | null = null;

/**
 * The key passes are signed with: slow to derive, so a stolen pass can't be turned back into the
 * password by fast guessing. Derived once per password per server instance.
 */
function signingKey(password: string): Buffer {
  if (derived?.password !== password) {
    derived = { password, key: scryptSync(password, "copypaste-site-unlock", 32) };
  }
  return derived.key;
}

const sign = (password: string, expires: number) =>
  createHmac("sha256", signingKey(password)).update(`site-unlock:${expires}`).digest("base64url");

/** Slows guessing: there is no rate limit, so a long password is the real defense. */
export const WRONG_PASSWORD_DELAY_MS = 1_000;

/**
 * Checks `attempt` against the site's `password`, for every way in (the lock page's form, the
 * API's `SITE_UNLOCK_PATH`): a new pass when it is right, else null after
 * `WRONG_PASSWORD_DELAY_MS`.
 */
export async function attemptUnlock(password: string, attempt: string): Promise<string | null> {
  if (sameSecret(password, attempt)) return issuePass(password, Date.now());
  await new Promise((resolve) => setTimeout(resolve, WRONG_PASSWORD_DELAY_MS));
  return null;
}

/**
 * A pass that unlocks the site until it expires, or until the password changes, since the
 * password is its signing key.
 */
export function issuePass(password: string, now: number): string {
  const expires = now + UNLOCK_SECONDS * 1000;
  return `${expires}.${sign(password, expires)}`;
}

export function isPassValid(password: string, pass: string | undefined, now: number): boolean {
  const [expiresText, signature, ...rest] = pass?.split(".") ?? [];
  const expires = Number(expiresText);
  if (signature === undefined || rest.length > 0 || !Number.isSafeInteger(expires)) return false;
  return expires > now && sameSecret(sign(password, expires), signature);
}

/**
 * Whether `request` carries a pass valid for `password`: a browser's in the unlock cookie, another
 * client's in `SITE_PASS_HEADER`.
 */
export function presentsValidPass(request: Request, password: string): boolean {
  const now = Date.now();
  const presented = [
    requestCookie(request, UNLOCK_COOKIE),
    request.headers.get(SITE_PASS_HEADER) ?? undefined,
  ];
  return presented.some((pass) => isPassValid(password, pass, now));
}
