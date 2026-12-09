// The links a clip holds, as the SQL tests give and read them.
import { READING_LINK_KINDS, type LinkKind } from "@copypaste/core/access";
import {
  ENTRY_KEY_MAC_LENGTH,
  MAX_CLIP_LINKS_OF_A_KIND,
  SEALED_LINK_SECRET_LENGTH,
} from "@copypaste/core/limits";
import { one, WRAPPED_KEY } from "./test-db.ts";

export type StoredLink = { link_id: string; kind: LinkKind; secret: string; key_id: string | null };
/** What `channel_subject_of` reads of a clip, as a link write returns it (`announce_on`). */
type Subject = Record<string, unknown>;
type AddAnswer = { status: string; link_id?: string; links?: StoredLink[]; announce_on?: Subject };

export const PLAIN_SECRET = "AbC_-9xyzXYZ0123456789";
export const SEALED_SECRET = "B".repeat(SEALED_LINK_SECRET_LENGTH - 2) + "==";
/** A write-only link's code of its clip's entry public key, of its stored shape. */
export const ENTRY_KEY_MAC = "M".repeat(ENTRY_KEY_MAC_LENGTH - 1) + "=";

/** A token hash of its stored form, new each call. */
export const tokenHash = () => crypto.randomUUID().replaceAll("-", "").repeat(2);

/**
 * A link as a device sends one, of `kind`, for an unencrypted clip unless `secret` says: on an
 * encrypted one, a link whose holder reads the text (`READING_LINK_KINDS`) carries its read slot,
 * and a write-only link its code of the clip's entry public key.
 */
export const link = (kind: LinkKind, secret = PLAIN_SECRET) => ({
  link_id: crypto.randomUUID() as string,
  kind,
  token_hash: tokenHash(),
  secret,
  read_slot: READING_LINK_KINDS.includes(kind) && secret !== PLAIN_SECRET ? WRAPPED_KEY : null,
  entry_key_mac: kind === "write" && secret !== PLAIN_SECRET ? ENTRY_KEY_MAC : null,
});

export type AddOptions = {
  burn?: boolean;
  keyId?: string | null;
  replaces?: string | null;
  idempotencyKey?: string | null;
  /** The site's most links of the link's kind (`maxLinksOfKind`); unset, every site's ceiling. */
  maxLinks?: number;
};

export async function addLink(
  clipId: string,
  sent: ReturnType<typeof link>,
  {
    burn = false,
    keyId = null,
    replaces = null,
    idempotencyKey = null,
    maxLinks = MAX_CLIP_LINKS_OF_A_KIND,
  }: AddOptions = {},
) {
  const { answer } = await one<{ answer: AddAnswer }>(
    `select copypaste.add_clip_link_as_authorized($1, $2, $3, $4::jsonb, $5, $6, $7) as answer`,
    [clipId, burn, keyId, JSON.stringify(sent), maxLinks, replaces, idempotencyKey],
  );
  return answer;
}

export async function removeLink(
  clipId: string,
  linkId: string,
  burn = false,
  keyId: string | null = null,
) {
  const { answer } = await one<{
    answer: { status: string; links?: StoredLink[]; announce_on?: Subject };
  }>(`select copypaste.remove_clip_link_as_authorized($1, $2, $3, $4) as answer`, [
    clipId,
    burn,
    keyId,
    linkId,
  ]);
  return answer;
}

export const linksOf = (clipId: string) =>
  one<{ links: StoredLink[] }>("select copypaste.clip_links_of($1) as links", [clipId]).then(
    (r) => r.links,
  );

export const versionOf = (clipId: string) =>
  one<{ version: number }>("select version from clips where id = $1", [clipId]).then(
    (r) => r.version,
  );

/**
 * The clip a link's holder sending the token `hash` hashes reaches, and the link
 * (`find_and_renew_clip_by_link`), renewing it for a link of `renewing` kinds, whole `withText`.
 */
export const findByLink = (hash: string, { renewing = [] as LinkKind[], withText = false } = {}) =>
  one<{ found: { link: Record<string, unknown>; clip: Record<string, unknown> } | null }>(
    "select copypaste.find_and_renew_clip_by_link($1, $2, $3) as found",
    [hash, renewing, withText],
  ).then((r) => r.found);
