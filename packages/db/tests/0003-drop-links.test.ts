import { DROP_LINKS_CASES, type DropLinksCase } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { addLink, link, linksOf, PLAIN_SECRET, SEALED_SECRET } from "./link-db.ts";
import {
  createClip,
  createClipInSlots,
  db,
  maybeOne,
  IN_SLOTS,
  setupMigratedDb,
} from "./test-db.ts";

setupMigratedDb();

describe("clips_drop_links", () => {
  // The columns each change sets, beside the clip's own.
  const CHANGES: Record<DropLinksCase["change"], string> = {
    burnOn: "burn_after_read = true",
    burnOff: "burn_after_read = false",
    newKey: "key_id = 'key-2'",
    encrypt: `${IN_SLOTS}, key_id = 'key-1'`,
    decrypt:
      "encrypted = false, key_id = null, write_proof_hash = null, " +
      "entry_public_key = null, entry_private_key = null",
    text: "content = 'new'",
  };

  it.each(DROP_LINKS_CASES)("drops a clip's links once it $when: $drops", async (c) => {
    const encrypted = c.clip === "encrypted";
    const clipId = encrypted ? await createClipInSlots() : await createClip();
    const keyId = encrypted ? "key-1" : null;
    await addLink(clipId, link("read", encrypted ? SEALED_SECRET : PLAIN_SECRET), { keyId });
    if (c.clip === "burning") {
      await db.query("update clips set burn_after_read = true where id = $1", [clipId]);
      // Turning it on dropped the link: given again, as on a clip made burning.
      await db.query(
        `insert into clip_links (clip_id, link_id, kind, token_hash, secret)
         values ($1, gen_random_uuid(), 'read', $2, $3)`,
        [clipId, "f".repeat(64), PLAIN_SECRET],
      );
    }
    // Turning encryption off: its slots go first, as a rekey to none deletes them.
    if (c.change === "decrypt")
      await db.query("delete from clip_key_slots where clip_id = $1", [clipId]);
    await db.query(`update clips set ${CHANGES[c.change]} where id = $1`, [clipId]);
    expect(await linksOf(clipId)).toHaveLength(c.drops ? 0 : 1);
  });

  it("goes with its clip", async () => {
    const clipId = await createClip();
    await addLink(clipId, link("read"));
    await db.query("delete from clips where id = $1", [clipId]);
    expect(await maybeOne("select from clip_links where clip_id = $1", [clipId])).toBeUndefined();
  });
});
