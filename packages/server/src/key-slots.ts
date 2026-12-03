import type { NewKeySlot } from "@copypaste/db/queries";
import type { KeySlot } from "@copypaste/protocol/api";

/** A stored slot as the API returns it, without its clip key's id and when it was added. */
export function toKeySlot(row: NewKeySlot): KeySlot {
  const { slot_id: slotId, salt, wrapped_root: wrappedRoot } = row;
  const shared = { slotId, salt, wrappedRoot };
  if (row.kind === "link") {
    // A link's slot has its sealed secret (`clip_key_slots_sealed_secret_iff_link`).
    if (row.sealed_secret === null) throw new Error("A link's slot has no sealed secret");
    return { ...shared, kind: "link", kdfIterations: null, sealedSecret: row.sealed_secret };
  }
  // A passphrase's slot has its count (`clip_key_slots_kdf_iterations_iff_passphrase`).
  if (row.kdf_iterations === null) throw new Error("A passphrase's slot has no iteration count");
  return { ...shared, kind: "passphrase", kdfIterations: row.kdf_iterations, sealedSecret: null };
}

/** A slot a request sends, as the database stores it (`insert_key_slots`). */
export function newKeySlot(slot: KeySlot): NewKeySlot {
  return {
    slot_id: slot.slotId,
    kind: slot.kind,
    salt: slot.salt,
    kdf_iterations: slot.kdfIterations,
    wrapped_root: slot.wrappedRoot,
    sealed_secret: slot.sealedSecret,
  };
}
