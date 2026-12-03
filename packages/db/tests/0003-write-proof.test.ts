import { describe, expect, it } from "vitest";
import { createClipInSlots, db, maybeOne, PROOF_HASH, setupMigratedDb } from "./test-db.ts";

setupMigratedDb();

const OTHER_PROOF_HASH = "f".repeat(64);

const keyOf = (clipId: string) =>
  maybeOne<{ key_id: string | null; write_proof_hash: string | null }>(
    "select key_id, write_proof_hash from clips where id = $1",
    [clipId],
  );

describe("clips_write_proof_moves_with_key", () => {
  it.each([
    ["another write proof", `write_proof_hash = '${OTHER_PROOF_HASH}'`],
    ["no write proof, the key id kept", "write_proof_hash = null, encrypted = false"],
  ])("refuses %s under the clip's key id", async (_, change) => {
    const clipId = await createClipInSlots();
    await expect(
      db.query(`update clips set ${change} where id = $1`, [clipId]),
    ).rejects.toMatchObject({ code: "22023" });
    expect(await keyOf(clipId)).toEqual({ key_id: "key-1", write_proof_hash: PROOF_HASH });
  });

  it("lets a write that changes nothing of the key through", async () => {
    const clipId = await createClipInSlots();
    await db.query(
      `update clips set write_proof_hash = '${PROOF_HASH}', content = 'x' where id = $1`,
      [clipId],
    );
    expect(await keyOf(clipId)).toEqual({ key_id: "key-1", write_proof_hash: PROOF_HASH });
  });
});
