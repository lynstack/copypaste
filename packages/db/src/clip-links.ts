import type { LinkKind } from "@copypaste/core/access";
import { type ReadBudget, readBudgetArgs } from "./address-budget.ts";
import type { AuthorizedClip } from "./authorized-clip.ts";
import type { ChannelSubjectRow } from "./channel-subject.ts";
import type { WholeClip, ClipWithoutText } from "./clip-rows.ts";
import type { DbDriver } from "./db-driver.ts";
import { readOrRefused } from "./refusable.ts";

/** What a link lets its holder do: read the clip, or send into it. */
export type ClipLinkKind = LinkKind;

/**
 * A link a clip holds, as `clip_links_of` lists it: its secret as written on an unencrypted clip,
 * sealed under the links' secrets key of the clip key `key_id` on an encrypted one.
 */
export type ClipLinkRow = {
  link_id: string;
  kind: ClipLinkKind;
  secret: string;
  key_id: string | null;
};

/**
 * A link as a request gives it: the id its device chose (which its sealed secret is bound to), its
 * token's hash (`hashSecret`), never the token, a read-only link's read slot on an encrypted
 * clip (null for any other) and a write-only link's code of an encrypted clip's entry public key
 * (`entryKeyMac`; null for any other).
 */
export type NewClipLink = {
  link_id: string;
  kind: ClipLinkKind;
  token_hash: string;
  secret: string;
  read_slot: string | null;
  entry_key_mac: string | null;
};

/**
 * `add_clip_link_as_authorized`'s result: "ok" with the new link's id, the clip's links and the
 * clip as it was before (`announce_on`), whose channels its devices are on;
 * "replayed" (the clip holds the record of this request's `idempotencyKey`: another copy of it
 * committed first) with that copy's link's id and the clip's links; "gone" (no clip, or expired),
 * "changed" (its burn-after-read setting or key moved, or it burns after reading), "taken" (the
 * clip holds a link of the id the device chose), "missing" (the link it replaces is no longer the
 * clip's, or of another kind) or "full" (it replaces none, and the clip holds the site's limit of
 * that kind, or `MAX_CLIP_LINKS_OF_A_KIND` when fewer). A link the table's checks refuse raises the
 * database's error.
 */
export type AddClipLinkResult =
  | { status: "ok"; link_id: string; links: ClipLinkRow[]; announce_on: ChannelSubjectRow }
  | { status: "replayed"; link_id: string; links: ClipLinkRow[] }
  | { status: "gone" | "changed" | "taken" | "missing" | "full" };

/**
 * Gives the clip `link`, in place of its link `replaces` when one is named, else beside fewer than
 * `maxLinks` of its kind (the site's `maxLinksOfKind`), as authorized against its burn-after-read
 * setting and key (`add_clip_link_as_authorized`), moving its version on; keeps the request
 * `idempotencyKey` with the new link's id.
 */
export async function addClipLinkAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  link: NewClipLink,
  maxLinks: number,
  replaces: string | null,
  idempotencyKey: string | null,
): Promise<AddClipLinkResult> {
  const data = await db.call("add_clip_link_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_link: link,
    p_max_links: maxLinks,
    ...(replaces ? { p_replaces: replaces } : {}),
    ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
  });
  return data as AddClipLinkResult;
}

/**
 * `remove_clip_link_as_authorized`'s result: "ok" with the clip's links, whether it held the
 * link (`taken`, its version moved on only then) and the clip as it was before (`announce_on`),
 * whose channels its devices are on; "gone" (no clip, or expired) or "changed" (its
 * burn-after-read setting or key moved).
 */
export type RemoveClipLinkResult =
  | { status: "ok"; taken: boolean; links: ClipLinkRow[]; announce_on: ChannelSubjectRow }
  | { status: "gone" | "changed" };

/**
 * Takes the link `linkId` from the clip, as authorized against its burn-after-read setting and
 * key (`remove_clip_link_as_authorized`).
 */
export async function removeClipLinkAsAuthorized(
  db: DbDriver,
  clip: AuthorizedClip,
  linkId: string,
): Promise<RemoveClipLinkResult> {
  const data = await db.call("remove_clip_link_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: clip.burn_after_read,
    p_key_id: clip.key_id,
    p_link_id: linkId,
  });
  return data as RemoveClipLinkResult;
}

/** The link a holder named, as `find_and_renew_clip_by_link` found it beside its clip. */
export type FoundLink = {
  link_id: string;
  kind: ClipLinkKind;
  /** A read-only link's read slot on an encrypted clip (`wrapContentKey`); null for any other. */
  read_slot: string | null;
  /** A write-only link's code of an encrypted clip's entry public key; null for any other. */
  entry_key_mac: string | null;
};

/** A clip a link's holder reaches, as `find_and_renew_clip_by_link` loads it, and the link. */
export type ClipByLink<C> = { link: FoundLink; clip: C };

/**
 * Loads the live clip of the link whose token has the hash `tokenHash`, by its id, and the link,
 * renewing a clip kept while in use when the link is of one of `renewingKinds`
 * (`find_and_renew_clip_by_link`): the clip whole, text included, with `withText`, else without
 * it. Null when no link has the hash, its clip expired, or the clip no longer holds the link. What
 * it loads is spent from `reads` first: throws `ReadRefused` past it.
 */
export function findAndRenewClipByLink(
  db: DbDriver,
  tokenHash: string,
  renewingKinds: readonly ClipLinkKind[],
  withText: true,
  reads: ReadBudget,
): Promise<ClipByLink<WholeClip> | null>;
export function findAndRenewClipByLink(
  db: DbDriver,
  tokenHash: string,
  renewingKinds: readonly ClipLinkKind[],
  withText: false,
  reads: ReadBudget,
): Promise<ClipByLink<ClipWithoutText> | null>;
export async function findAndRenewClipByLink(
  db: DbDriver,
  tokenHash: string,
  renewingKinds: readonly ClipLinkKind[],
  withText: boolean,
  reads: ReadBudget,
): Promise<ClipByLink<WholeClip | ClipWithoutText> | null> {
  const data = await readOrRefused(
    db.call("find_and_renew_clip_by_link", {
      p_token_hash: tokenHash,
      p_renewing_kinds: [...renewingKinds],
      p_with_text: withText,
      ...readBudgetArgs(reads),
    }),
  );
  return (data as ClipByLink<WholeClip | ClipWithoutText> | null) ?? null;
}
