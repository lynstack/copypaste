import { readFileSync } from "node:fs";
import path from "node:path";
import type { OwnerTokens } from "@copypaste/client/api";
import { isOwnerToken, randomOwnerToken } from "@copypaste/protocol/api";
import { hashedName, removeQuietly, writePrivateFile } from "./private-file.ts";

/** The folder in the CLI's config folder that holds one file per owner token. */
export const OWNER_TOKENS_FOLDER = "owner-tokens";

/**
 * The owner tokens this user holds for the clips they made on `server`, one file each in
 * `folder`'s `OWNER_TOKENS_FOLDER`, readable by them alone (0600, in 0700 folders). A file each,
 * so two runs at once never write over each other's tokens. One that can't be read or written
 * leaves the CLI without ownership, as a browser without storage is.
 */
export function fileOwnerTokens(folder: string, server: string): OwnerTokens {
  const tokensAt = path.join(folder, OWNER_TOKENS_FOLDER);
  // Named by a hash of the server and the clip's name, never the name itself.
  const fileOf = (slug: string) => path.join(tokensAt, hashedName(server, slug));

  const get = (slug: string) => {
    try {
      return readFileSync(fileOf(slug), "utf8");
    } catch {
      return null;
    }
  };

  /**
   * Writes `token` as `slug`'s, `exclusive`ly (none kept before) or over the one kept. Storage
   * unavailable, or claimed meanwhile by another run: the token kept is read back.
   */
  const store = (slug: string, token: string, { exclusive }: { exclusive: boolean }) =>
    writePrivateFile(fileOf(slug), token, exclusive ? "create" : "replace");

  return {
    get,
    claim(slug) {
      const held = get(slug);
      if (held !== null && isOwnerToken(held)) return held;
      store(slug, randomOwnerToken(), { exclusive: held === null });
      return get(slug);
    },
    set(slug, token) {
      store(slug, token, { exclusive: false });
    },
    drop(slug, token) {
      if (get(slug) === token) removeQuietly(fileOf(slug));
    },
  };
}
