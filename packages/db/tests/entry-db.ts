// A clip's entries and entry keys, as the SQL tests send and read them.
import { MAX_PENDING_ENTRIES, MAX_PENDING_ENTRY_BYTES } from "@copypaste/core/limits";
import { addLink, link } from "./link-db.ts";
import { db, one } from "./test-db.ts";

export type StoredEntry = { seq: number; key_id: string | null; entry: string };
type SendAnswer = { status: string; seq?: number; slug?: string; announce_on?: unknown };

/** Gives the clip a write-only link, as an unencrypted clip keeps one; its id. */
export async function giveWriteLink(clipId: string) {
  const sent = link("write");
  await addLink(clipId, sent);
  return sent.link_id;
}

export type SendOptions = {
  burn?: boolean;
  keyId?: string | null;
  maxEntries?: number;
  maxBytes?: number;
  idempotencyKey?: string | null;
};

export async function sendEntry(
  clipId: string,
  linkId: string,
  entry: string,
  {
    burn = false,
    keyId = null,
    maxEntries = MAX_PENDING_ENTRIES,
    maxBytes = MAX_PENDING_ENTRY_BYTES,
    idempotencyKey = null,
  }: SendOptions = {},
) {
  const { answer } = await one<{ answer: SendAnswer }>(
    `select copypaste.send_clip_entry_as_authorized($1, $2, $3, $4, $5, $6, $7, $8) as answer`,
    [clipId, burn, keyId, linkId, entry, maxEntries, maxBytes, idempotencyKey],
  );
  return answer;
}

/** The entries the clip holds, oldest first, as its table has them. */
export const entriesOf = async (clipId: string) =>
  (
    await db.query<StoredEntry>(
      "select seq::int as seq, key_id, entry from clip_entries where clip_id = $1 order by seq",
      [clipId],
    )
  ).rows;

/** A clip holding a write-only link and `texts` sent by it, in order; its id and the entries. */
export async function clipWithEntries(clipId: string, texts: readonly string[]) {
  const linkId = await giveWriteLink(clipId);
  for (const text of texts) await sendEntry(clipId, linkId, text);
  return { linkId, entries: await entriesOf(clipId) };
}
