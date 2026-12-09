import type { LinkKind } from "@copypaste/core/access";
import {
  clipInLocation,
  clipAddressPath,
  type HeldLink,
  type NoClipReason,
  holderLinkPath,
} from "@copypaste/core/clip-link";
import { isValidSlug } from "@copypaste/core/slug";
import { CliError } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";
import { serverUrl } from "./settings.ts";

/**
 * A clip by its site and its name, and the secret its link carries after the name (null: none),
 * which a secret link's key is made from.
 */
export type ClipTarget = { server: string; slug: string; secret: string | null };

/** Why a link names no clip the CLI can open, by `clipInLocation`'s reason. */
const NO_CLIP_IN_LINK: Record<NoClipReason, (link: string) => string> = {
  malformed: (link) => `No clip name in ${link}: a clip's link ends in /clip#<name>.`,
  unsupported: (link) => `${link} needs a newer version of copypaste: update it to open this link.`,
  incomplete: (link) =>
    `${link} is cut short: the key at its end is incomplete. Copy the whole link.`,
};

/** The link of the clip `slug` on `server`, with `secret` after its name, as the CLI prints it. */
export const clipUrl = ({ server, slug, secret }: ClipTarget) =>
  `${server}${clipAddressPath(slug, secret)}`;

/**
 * A clip by a read-only or write-only link of it: its site, the link's kind, and what the link
 * carries (its secret, and whether it says its clip is encrypted).
 */
export type HolderTarget = { server: string; kind: LinkKind } & HeldLink;

/** What a command's argument names: a clip by its name, or by a read-only or write-only link. */
export type AnyTarget = ({ form: "named" } & ClipTarget) | ({ form: "holder" } & HolderTarget);

/** The link `target` names the clip by, on its site, as the CLI prints it. */
export const holderUrl = ({ server, kind, ...held }: HolderTarget) =>
  `${server}${holderLinkPath(kind, held)}`;

/**
 * Why a command refuses a link of each kind where it can't use one: every command but `get` a
 * read-only link, every command but `send` a write-only one. Never quotes the link, which carries
 * its secret into logs.
 */
const HOLDER_REFUSALS: Record<LinkKind, string> = {
  read: "That is a read-only link: only copypaste get reads it.",
  write: "That is a write-only link: only copypaste send sends by it.",
};

/** The usage `CliError` a command refuses a link of `kind` with (`HOLDER_REFUSALS`). */
export const refusedHolder = (kind: LinkKind) => new CliError("usage", HOLDER_REFUSALS[kind]);

/**
 * What `arg` names, and the site: a clip's link, or a read-only or write-only link of it, names
 * both, the site mounted at any path; a bare name takes it from `serverUrl` (`--server`,
 * `COPYPASTE_URL`, else the `server` setting). `--server` names the site over a link's too.
 * Throws a usage `CliError` for a link that names no clip (`NO_CLIP_IN_LINK`, by its reason) or a
 * bare name the site can't hold.
 */
export function anyTarget(
  arg: string,
  serverOption: string | undefined,
  env: CliIo["env"],
): AnyTarget {
  if (/^https?:\/\//i.test(arg)) {
    const url = new URL(arg);
    const named = clipInLocation(url.pathname, url.hash);
    if (named.form === "invalid") throw new CliError("usage", NO_CLIP_IN_LINK[named.reason](arg));
    // The site is all the link names before the clip: its origin and the path it is mounted at.
    const site = `${url.origin}${url.pathname.slice(0, url.pathname.lastIndexOf("/"))}`;
    const server = serverUrl(serverOption ?? site, env);
    if (named.form === "holder") {
      const { kind, secret, encrypted } = named;
      return { form: "holder", server, kind, secret, encrypted };
    }
    return { form: "named", server, slug: named.name, secret: named.secret };
  }
  if (!isValidSlug(arg)) {
    throw new CliError(
      "usage",
      "A clip name is up to 64 lowercase letters, digits and dashes, not starting or ending with one.",
    );
  }
  return { form: "named", server: serverUrl(serverOption, env), slug: arg, secret: null };
}

/**
 * The clip `arg` names by its name or its link, and the site, as `anyTarget` reads them. Throws
 * a usage `CliError` for a read-only or write-only link too, which names no clip (`refusedHolder`).
 */
export function clipTarget(
  arg: string,
  serverOption: string | undefined,
  env: CliIo["env"],
): ClipTarget {
  const target = anyTarget(arg, serverOption, env);
  if (target.form === "holder") throw refusedHolder(target.kind);
  const { form: _form, ...named } = target;
  return named;
}
