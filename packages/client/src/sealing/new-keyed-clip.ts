import type { ClipPayload, KeySlot, SaveClipRequest } from "@copypaste/protocol/api";
import type { ClipKey, ClipKeys, SlotOpener } from "./clip-key.ts";
import type { SealKey, TextToSeal } from "./sealing.ts";

/**
 * A clip's key as the device holds it once it opened or made the clip's slot: the clip key, how
 * the slot opens (`opener`), and the clip key's slots as the device last knew them, which a create
 * sends.
 */
export type HeldKey = ClipKey & { opener: SlotOpener; slots: readonly KeySlot[] };

/**
 * The key a clip's key names (`keyId`) and its slots, as the server returns them, which a device
 * opens with a passphrase, a link's secret or a slot key it holds. An unencrypted clip has none.
 */
export type ClipKeyLock = { keyId: string; slots: readonly KeySlot[] };

/** The lock of `clip`'s key; null for an unencrypted clip. */
export function clipKeyLockOf(
  clip: Pick<ClipPayload, "encrypted" | "keyId"> & { keySlots?: readonly KeySlot[] },
): ClipKeyLock | null {
  if (!clip.encrypted || clip.keyId === null) return null;
  return { keyId: clip.keyId, slots: clip.keySlots ?? [] };
}

/** The lock of the key `held` names: its id and its slots. */
export const lockOfHeld = ({ keyId, slots }: Pick<HeldKey, "keyId" | "slots">): ClipKeyLock => ({
  keyId,
  slots,
});

/**
 * A new clip's create, with the key its text was sealed under (null: unencrypted). Its body is
 * made for the name it is sent under (`bodyFor`): each slot is bound to the clip's name, so a
 * create sent again under a new name, the one it first took being taken, wraps its slots again
 * for it, and they become `key`'s slots.
 */
export type NewKeyedClip = {
  key: HeldKey | null;
  bodyFor: (slug: string) => Promise<SaveClipRequest>;
};

/** What a new clip is made of, as a person picks it. */
export type NewClipInputs = {
  text: string;
  /** The passphrase it is encrypted with; null or empty: unencrypted, but for `linkSecret`. */
  passphrase: string | null;
  /**
   * The secret of the secret link it is encrypted under (`#name.k1<secret>`), in place of a
   * passphrase; null or left out: none.
   */
  linkSecret?: string | null;
  burnAfterRead: boolean;
  /** Its lifetime in minutes; null keeps it while in use; undefined, the site's default. */
  ttlMinutes: number | null | undefined;
};

/**
 * What a new clip is made of (`NewClipInputs`), and `opener`, the key of a slot the device holds
 * that the new clip's slot opens with instead of its passphrase or link's secret: a copy of a clip
 * opened with it, encrypted the same way. Null or left out: none.
 */
export type KeyedClipInputs = NewClipInputs & { opener?: SlotOpener | null };

/** What a new clip's slot is made of: a slot key held, a link's secret or a passphrase. */
type KeyedBy = { opener: SlotOpener } | { linkSecret: string } | { passphrase: string };

/** What `inputs` key a new clip by, in that order; null: nothing, an unencrypted clip. */
function keyedBy({ opener, linkSecret, passphrase }: KeyedClipInputs): KeyedBy | null {
  if (opener) return { opener };
  if (linkSecret) return { linkSecret };
  return passphrase ? { passphrase } : null;
}

/** What a clip's whole text is sealed with, a doc's text alone (an empty state). */
const asText = (text: string): TextToSeal => ({
  text,
  state: new Uint8Array(),
  snapshot: new Uint8Array(),
  createdAt: null,
});

/**
 * How a new clip's create is made from text typed in one go, encrypted under a new clip key in a
 * slot (`createClipKeys`), its text sealed by `sealText`: the home page's and the CLI's.
 */
export function keyedClipRequester(
  clipKeys: Pick<
    ClipKeys,
    "newClipKey" | "newPassphraseSlot" | "newLinkSlot" | "slotFor" | "newEntryKey"
  >,
  sealText: (under: SealKey | null, sent: TextToSeal) => Promise<{ content: string }>,
) {
  /** The new clip's slot's opener, made of what `keyedBy` names. */
  async function openerFor(clipKey: ClipKey, made: KeyedBy): Promise<SlotOpener> {
    if ("opener" in made) return made.opener;
    const slot =
      "linkSecret" in made
        ? await clipKeys.newLinkSlot("", clipKey, made.linkSecret)
        : await clipKeys.newPassphraseSlot("", clipKey, made.passphrase);
    return slot.opener;
  }

  /**
   * The create of a clip holding `inputs.text`: under a new clip key, in a slot opened by
   * `inputs.opener` (a slot key the device holds, which seals into it), else for its link's
   * secret, or else its passphrase; or unencrypted without any. Made only while the name is free
   * (`createOnly`). Throws when `inputs.opener` can't seal into a slot.
   */
  return async function newClipRequest(inputs: KeyedClipInputs): Promise<NewKeyedClip> {
    const made = keyedBy(inputs);
    const clipKey = made && (await clipKeys.newClipKey());
    const { content } = await sealText(clipKey, asText(inputs.text));
    const settings = {
      content,
      burnAfterRead: inputs.burnAfterRead,
      // None asked: the server gives the site's default.
      ...(inputs.ttlMinutes === undefined ? {} : { ttlMinutes: inputs.ttlMinutes }),
      createOnly: true,
    };
    if (!made || !clipKey) {
      return { key: null, bodyFor: async () => ({ ...settings, encrypted: false }) };
    }
    // A slot's key, which `bodyFor` seals into a slot for each name the create goes under.
    const opener = await openerFor(clipKey, made);
    const slotId = crypto.randomUUID();
    // Fails now, not under the first name, when the opener can't seal.
    await clipKeys.slotFor("", clipKey, opener, slotId);
    const key: HeldKey = { ...clipKey, opener, slots: [] };
    const entryKey = await clipKeys.newEntryKey(clipKey);
    const bodyFor = async (slug: string): Promise<SaveClipRequest> => {
      const slot = await clipKeys.slotFor(slug, clipKey, opener, slotId);
      key.slots = [slot];
      return {
        ...settings,
        encrypted: true,
        keyId: clipKey.keyId,
        keySlots: [slot],
        keyProof: clipKey.proof,
        entryKey,
      };
    };
    return { key, bodyFor };
  };
}
