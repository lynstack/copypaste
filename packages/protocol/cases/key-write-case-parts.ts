// The types and values the key write cases are made of, shared by the tables of each.
/**
 * The clip a key write finds: unencrypted ("plain"), or encrypted under the clip's key, its slots
 * of each kind (one passphrase's by default, for an encrypted one), its read-only links (none by
 * default), its live files, all pending, and its version, 1 unless it moved on.
 */
export type KeyWriteClip = {
  keyed: "plain" | "encrypted";
  expired?: boolean;
  passphraseSlot?: boolean;
  linkSlots?: number;
  readLinks?: number;
  files?: number;
  movedOn?: boolean;
};

/**
 * What a write was authorized against, beside the clip: its burn-after-read as read (changed
 * since when "changed"), and the key it names, the clip's own (none for an unencrypted clip),
 * another, or none.
 */
export type KeyWriteAuthorized = { burnChanged?: boolean; expects?: "clip's" | "other" | "none" };

/** A clip encrypted under the clip's key, with a passphrase's slot. */
export const encrypted = { keyed: "encrypted" } as const;
