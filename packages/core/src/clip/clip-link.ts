import type { LinkKind } from "./access.ts";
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
 * What a read-only or write-only link carries in place of a name, by the link's kind: its kind
 * letter and version, then its secret (`#.r1<secret>`), as a request names its token
 * (`CLIP_LINK_HEADER`).
 */
export const LINK_PARTS = { read: "r1", write: "w1" } as const satisfies Record<LinkKind, string>;

/**
 * The part a read-only or write-only link of an encrypted clip ends in (`#.w1<secret>.e1`): the
 * link itself says its clip is encrypted, so its holder takes no server's word that it isn't.
 */
const ENCRYPTED_PART = "e1";

/**
 * What a read-only or write-only link carries: its secret, and whether the clip it was given for
 * was encrypted (`ENCRYPTED_PART`), which its holder checks the clip it is handed against
 * (`linkFitsEncryption`).
 */
export type HeldLink = { secret: string; encrypted: boolean };

/**
 * Whether a clip under the key `keyId` (null: unencrypted) is encrypted as `link` says the clip it
 * was given for is. A clip's links are given anew with each key, so false is a clip put in place
 * of the link's own, or a server saying an encrypted clip is not: its holder then reads nothing as
 * the clip's and sends nothing as written.
 */
export const linkFitsEncryption = (link: HeldLink, keyId: string | null) =>
  link.encrypted === (keyId !== null);

/**
 * The link to the clip `name` below the site's base path, with the secret its key is made from
 * when `secret` is one: both in the fragment, which no request carries, so no page load names the
 * clip or its key.
 */
export const clipAddressPath = (name: string, secret: string | null = null) =>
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
 * What a page's location names: a clip by its link (`clipAddressPath`), with the secret of its key
 * if the link carries one (null: none); a clip by a read-only or write-only link alone, with its
 * kind and what it carries (`holderLinkPath`), which names no clip; else why it names none.
 */
export type ClipLocation =
  | { form: "link"; name: string; secret: string | null }
  | ({ form: "holder"; kind: LinkKind } & HeldLink)
  | { form: "invalid"; reason: NoClipReason };

/**
 * The link of `kind` carrying `link`, below the site's base path: in the fragment, with no name
 * before it, so neither a page load nor the link itself names the clip; an encrypted clip's ends
 * in `ENCRYPTED_PART`.
 */
export const holderLinkPath = (kind: LinkKind, { secret, encrypted }: HeldLink) =>
  `${CLIP_LINK_PAGE}#.${LINK_PARTS[kind]}${secret}${encrypted ? `.${ENCRYPTED_PART}` : ""}`;

/** Self-contained, as `CLIP_NAME_IN_LOCATION` runs its source text: see `clipInLocation`. */
function readClipLocation(
  pathname: string,
  hash: string,
  patterns: {
    page: string;
    secretPart: string;
    holderParts: Readonly<Record<LinkKind, string>>;
    encryptedPart: string;
    name: RegExp;
    part: RegExp;
    secret: RegExp;
  },
): ClipLocation {
  const segment = pathname.slice(pathname.lastIndexOf("/") + 1);
  if (segment.toLowerCase() !== patterns.page) return { form: "invalid", reason: "malformed" };
  const [raw = "", ...parts] = hash.replace(/^#/, "").split(".");
  if (!parts.every((part) => patterns.part.test(part))) {
    return { form: "invalid", reason: "malformed" };
  }
  const [part, ...more] = parts;
  // A read-only or write-only link: its part with no name before it, then at most the part that
  // says its clip is encrypted. Any other part after it fails closed, below.
  const encrypted = more.length === 1 && more[0] === patterns.encryptedPart;
  if (raw === "" && (more.length === 0 || encrypted) && part !== undefined) {
    const holder = (Object.entries(patterns.holderParts) as [LinkKind, string][]).find(([, p]) =>
      part.startsWith(p),
    );
    if (holder !== undefined) {
      const [kind, holderPart] = holder;
      const held = part.slice(holderPart.length);
      if (!patterns.secret.test(held)) return { form: "invalid", reason: "incomplete" };
      return { form: "holder", kind, secret: held, encrypted };
    }
  }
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
  holderParts: LINK_PARTS,
  encryptedPart: ENCRYPTED_PART,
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
 * `location`, or null where it reads none (a read-only or write-only link names none): for an
 * inline script, which runs before the app's code has loaded. It gives a valid name alone, never a
 * part after it.
 */
export const CLIP_NAME_IN_LOCATION = `(()=>{const l=(${readClipLocation.toString()})(location.pathname,location.hash,{page:${JSON.stringify(PATTERNS.page)},secretPart:${JSON.stringify(SECRET_PART)},holderParts:${JSON.stringify(LINK_PARTS)},encryptedPart:${JSON.stringify(ENCRYPTED_PART)},name:${SLUG_PATTERN.toString()},part:${CAPABILITY_PATTERN.toString()},secret:${LINK_SECRET_PATTERN.toString()}});return l.form==="link"?l.name:null})()`;
