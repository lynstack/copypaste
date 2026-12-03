import { PASSPHRASE_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { world } from "./fake-world";

/** What a shared case says of its clip's key and of the requester's proof of it. */
type CaseKey = { encrypted?: boolean; keyId?: string; provesKey?: boolean };

/**
 * The fields of a case's clip, encrypted when it says so or names a key, under `keyId` (the key it
 * names, else `SAVE_CASE.keyId`), as the fake server holds them.
 */
export const caseClipKey = (clip: CaseKey | null, keyId = clip?.keyId ?? SAVE_CASE.keyId) =>
  clip?.encrypted === true || clip?.keyId !== undefined
    ? { encrypted: true, keyId, keySlots: [PASSPHRASE_SLOT] }
    : { encrypted: false, keyId: null };

/**
 * Has the fake server hold the hash of the case key's proof (`SAVE_CASE.keyProof`) for the key
 * `keyId`, and the tab send that proof when the case's requester proves the key.
 */
export function holdCaseProof(clip: CaseKey | null, keyId: string = SAVE_CASE.keyId) {
  world.proofs.set(keyId, SAVE_CASE.keyProof);
  world.tabProof = clip?.provesKey ? SAVE_CASE.keyProof : null;
}
