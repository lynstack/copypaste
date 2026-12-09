import { MAX_LINK_SLOTS } from "@copypaste/core/limits";
import { encrypted, type KeyWriteAuthorized, type KeyWriteClip } from "./key-write-case-parts.ts";

/**
 * Adding a slot (`add_key_slot_as_authorized`): of a kind, its id new or one the clip has; a copy
 * of a request that committed already (`record`: "kept", the clip holds its record), or a request
 * whose key a record holds that isn't its: another clip's, another kind of write's on this clip
 * ("otherWrite"), or one expired.
 */
export type AddSlotCase = {
  when: string;
  clip: KeyWriteClip | null;
  add: KeyWriteAuthorized & {
    kind: "passphrase" | "link";
    idTaken?: boolean;
    record?: "kept" | "anotherClip" | "otherWrite" | "expired";
  };
  outcome: "ok" | "gone" | "changed" | "replayed" | "encryption" | "slotTaken" | "full";
};

const link = { kind: "link" } as const;

/**
 * Adding a slot and what `add_key_slot_as_authorized` returns for each, in the order it checks
 * them: the clip live, its burn-after-read, the request's own record, its key, the slot's id, the
 * room. The SQL tests and the route tests' double (`test/key-doubles.ts`) both run every case.
 */
export const ADD_SLOT_CASES: readonly AddSlotCase[] = [
  { when: "a link's slot under the clip's key", clip: encrypted, add: link, outcome: "ok" },
  {
    when: "a passphrase's slot to a clip of links' alone",
    clip: { ...encrypted, passphraseSlot: false, linkSlots: 1 },
    add: { kind: "passphrase" },
    outcome: "ok",
  },
  { when: "no clip", clip: null, add: link, outcome: "gone" },
  { when: "a clip expired", clip: { ...encrypted, expired: true }, add: link, outcome: "gone" },
  {
    when: "burn-after-read changed",
    clip: encrypted,
    add: { ...link, burnChanged: true },
    outcome: "changed",
  },
  {
    // A copy of a request that committed is told "replayed", whatever it would meet now.
    when: "a copy of a request carried out, the clip under another key since",
    clip: encrypted,
    add: { ...link, record: "kept", expects: "other" },
    outcome: "replayed",
  },
  {
    when: "burn-after-read changed, a copy of a request carried out",
    clip: encrypted,
    add: { ...link, record: "kept", burnChanged: true },
    outcome: "changed",
  },
  {
    // Not this request's: carried out as any other.
    when: "its key's record, another clip's",
    clip: encrypted,
    add: { ...link, record: "anotherClip" },
    outcome: "ok",
  },
  {
    when: "its key's record, another kind of write's",
    clip: encrypted,
    add: { ...link, record: "otherWrite" },
    outcome: "ok",
  },
  {
    when: "its key's record, expired",
    clip: encrypted,
    add: { ...link, record: "expired" },
    outcome: "ok",
  },
  {
    when: "a slot id the clip has, its key's record expired",
    clip: encrypted,
    add: { ...link, record: "expired", idTaken: true },
    outcome: "slotTaken",
  },
  {
    when: "another key",
    clip: encrypted,
    add: { ...link, expects: "other" },
    outcome: "encryption",
  },
  {
    when: "a plain clip",
    clip: { keyed: "plain" },
    add: { ...link, expects: "none" },
    outcome: "encryption",
  },
  {
    when: "a slot id the clip has",
    clip: encrypted,
    add: { ...link, idTaken: true },
    outcome: "slotTaken",
  },
  {
    when: "a slot id the clip has, under another key",
    clip: encrypted,
    add: { ...link, idTaken: true, expects: "other" },
    outcome: "encryption",
  },
  {
    when: "a second passphrase's slot",
    clip: encrypted,
    add: { kind: "passphrase" },
    outcome: "full",
  },
  {
    when: `a link's slot past ${MAX_LINK_SLOTS}`,
    clip: { ...encrypted, linkSlots: MAX_LINK_SLOTS },
    add: link,
    outcome: "full",
  },
  {
    when: "a slot id the clip has, of a kind with no room",
    clip: encrypted,
    add: { kind: "passphrase", idTaken: true },
    outcome: "slotTaken",
  },
];
