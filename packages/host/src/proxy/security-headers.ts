import { connectOrigins } from "@copypaste/client/live-sync-settings";
import { isBareOrigin } from "@copypaste/core/origin";
import type { ShellConfig } from "../config";

const COMMON_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  // Clip URLs are the secret; don't hand them to other sites in the Referer header.
  "Referrer-Policy": "no-referrer",
};

// The config errors each proxy's config logged: one config per server instance.
const loggedConfigErrors = new WeakMap<ShellConfig, Set<string>>();

const MALFORMED = Symbol("malformed");

/**
 * A host setting for the CSP, or MALFORMED: that host is then left out, rather than every page
 * failing. Logged once per `config`, a server instance's, as the proxy reads it on every request.
 */
function hostSetting<T>(config: ShellConfig, read: () => T): T | typeof MALFORMED {
  try {
    return read();
  } catch (err) {
    const message = String(err);
    const logged = loggedConfigErrors.get(config) ?? new Set<string>();
    loggedConfigErrors.set(config, logged);
    if (!logged.has(message)) {
      logged.add(message);
      config.log("csp_config_error", { error: err });
    }
    return MALFORMED;
  }
}

/** `origin` itself, or a throw for anything else a CSP source list could be made to carry. */
export function exactOrigin(origin: string): string {
  if (isBareOrigin(origin)) return origin;
  throw new Error(`Origin ${JSON.stringify(origin)} is not a bare origin`);
}

function connectSources(config: ShellConfig): string {
  const realtime = hostSetting(config, () => connectOrigins(config.client()));
  // Where the browser uploads and downloads files: nowhere on a host that runs without a file
  // store. A storage setting that's missing or malformed allows none, so uploads fail rather than
  // go somewhere unintended.
  const files = hostSetting(
    config,
    () => config.storage()?.browserOrigins().map(exactOrigin) ?? [],
  );
  const sources = ["'self'"];
  if (Array.isArray(realtime)) sources.push(...realtime);
  if (Array.isArray(files)) sources.push(...files.filter((origin) => !sources.includes(origin)));
  return sources.join(" ");
}

/**
 * The headers every unlocked response carries. No nonces, so pages can stay prerendered; Next's
 * inline bootstrap scripts then need 'unsafe-inline'.
 */
export function appSecurityHeaders(config: ShellConfig, isDev: boolean): Record<string, string> {
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src ${connectSources(config)}`,
    // In-browser PDF previews are blob: URLs; a file is downloaded in a frame of the app's own,
    // at an address the download worker responds to (`saveStream` in `@copypaste/react`).
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return {
    "Content-Security-Policy": csp,
    ...COMMON_HEADERS,
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}

/**
 * The headers of the password page and of everything refused while the site is locked. Its CSP
 * names none of the app's hosts, so a locked site doesn't say what it talks to.
 */
export const LOCKED_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  ...COMMON_HEADERS,
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
};
