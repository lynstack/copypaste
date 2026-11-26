import { SLUG_PATTERN } from "./slug.ts";
import { CLIP_LINK_PAGE } from "../paths/paths.ts";

/**
 * The secret a secret link carries after its name (`#name.k1<secret>`): 16 random bytes,
 * base64url without padding, from which the clip's key is made (`@copypaste/crypto/link-key`).
 */
export const LINK_SECRET_PATTERN = /^[\w-]{22}$/;

/** The part after a name that carries a link's secret: kind `k`, version 1. */
const SECRET_PART = "k1";

/**
 * The link to the clip `name` below the site's base path, with the secret its key is made from
 * when `secret` is one: both in the fragment, which no request carries, so no page load names the
 * clip or its key.
 */
export const clipLinkPath = (name: string, secret: string | null = null) =>
  `${CLIP_LINK_PAGE}#${name}${secret === null ? "" : `.${SECRET_PART}${secret}`}`;

/**
 * A part after the name in a link's fragment (`#name.k1…`): a kind letter, a version digit and
 * base64url, none when cut short. `k1` carries the secret of a secret link; any other fails closed.
 */
const CAPABILITY_PATTERN = /^[a-z][0-9][\w-]*$/;

/**
 * Why a location names no clip: `malformed` names none (not the clip page's path, a name that
 * isn't valid, a bad percent-escape, a malformed part after the name), `unsupported` carries a
 * part this version can't read and must not ignore, `incomplete` carries a secret cut short or
 * otherwise not one.
 */
export type NoClipReason = "malformed" | "unsupported" | "incomplete";

/**
 * What a page's location names: a clip by its link (`clipLinkPath`), with the secret of its key
 * if the link carries one (null: none); else why it names none.
 */
export type ClipLocation =
  { form: "link"; name: string; secret: string | null } | { form: "invalid"; reason: NoClipReason };

/** Self-contained, as `CLIP_NAME_IN_LOCATION` runs its source text: see `clipInLocation`. */
function readClipLocation(
  pathname: string,
  hash: string,
  patterns: { page: string; secretPart: string; name: RegExp; part: RegExp; secret: RegExp },
): ClipLocation {
  const segment = pathname.slice(pathname.lastIndexOf("/") + 1);
  if (segment.toLowerCase() !== patterns.page) return { form: "invalid", reason: "malformed" };
  const [raw = "", ...parts] = hash.replace(/^#/, "").split(".");
  if (!parts.every((part) => patterns.part.test(part))) {
    return { form: "invalid", reason: "malformed" };
  }
  const [part, ...more] = parts;
  let secret: string | null = null;
  if (part !== undefined) {
    if (more.length > 0 || !part.startsWith(patterns.secretPart)) {
      return { form: "invalid", reason: "unsupported" };
    }
    secret = part.slice(patterns.secretPart.length);
    if (!patterns.secret.test(secret)) return { form: "invalid", reason: "incomplete" };
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw).toLowerCase();
  } catch {
    return { form: "invalid", reason: "malformed" };
  }
  if (!patterns.name.test(decoded)) return { form: "invalid", reason: "malformed" };
  return { form: "link", name: decoded, secret };
}

const PATTERNS = {
  page: CLIP_LINK_PAGE.slice(1),
  secretPart: SECRET_PART,
  name: SLUG_PATTERN,
  part: CAPABILITY_PATTERN,
  secret: LINK_SECRET_PATTERN,
};

/**
 * The clip a page's location names, whatever base path the site is mounted under: on the clip
 * link's page (`CLIP_LINK_PAGE`), the name in the fragment, percent-decoded and lowercased, and
 * the secret after it, as written; no other path names one. Never throws.
 */
export function clipInLocation(pathname: string, hash: string): ClipLocation {
  return readClipLocation(pathname, hash, PATTERNS);
}

/**
 * Source text of an expression giving the clip name `clipInLocation` reads from the page's
 * `location`, or null where it reads none: for an inline script, which runs before the app's code
 * has loaded. It gives a valid name alone, never a part after it.
 */
export const CLIP_NAME_IN_LOCATION = `(()=>{const l=(${readClipLocation.toString()})(location.pathname,location.hash,{page:${JSON.stringify(PATTERNS.page)},secretPart:${JSON.stringify(SECRET_PART)},name:${SLUG_PATTERN.toString()},part:${CAPABILITY_PATTERN.toString()},secret:${LINK_SECRET_PATTERN.toString()}});return l.form==="invalid"?null:l.name})()`;
