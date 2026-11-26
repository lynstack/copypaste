import { clipInLocation, clipLinkPath, type NoClipReason } from "@copypaste/core/clip-link";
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
  `${server}${clipLinkPath(slug, secret)}`;

/**
 * The clip `arg` names, and the site: a clip's link names both, the site mounted at any path; a
 * bare name takes it from `serverUrl` (`--server`, `COPYPASTE_URL`, else the `server` setting).
 * `--server` names the site over a link's too. Throws a usage `CliError` for a link that names no
 * clip (`NO_CLIP_IN_LINK`, by its reason) or a bare name the site can't hold.
 */
export function clipTarget(
  arg: string,
  serverOption: string | undefined,
  env: CliIo["env"],
): ClipTarget {
  if (/^https?:\/\//i.test(arg)) {
    const url = new URL(arg);
    const named = clipInLocation(url.pathname, url.hash);
    if (named.form === "invalid") throw new CliError("usage", NO_CLIP_IN_LINK[named.reason](arg));
    const { name: slug, secret } = named;
    // The site is all the link names before the clip: its origin and the path it is mounted at.
    const site = `${url.origin}${url.pathname.slice(0, url.pathname.lastIndexOf("/"))}`;
    return { server: serverUrl(serverOption ?? site, env), slug, secret };
  }
  if (!isValidSlug(arg)) {
    throw new CliError(
      "usage",
      "A clip name is up to 64 lowercase letters, digits and dashes, not starting or ending with one.",
    );
  }
  return { server: serverUrl(serverOption, env), slug: arg, secret: null };
}
