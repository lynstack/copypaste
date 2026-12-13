import { type ClipKey, clipKeys, type MadeSlot, type SlotOpener } from "#/entities/clip";
import { api, type ClipMeta, type KeySlot } from "#/shared/api";
import { type HeldKey, passphraseSlotKeys } from "#/shared/crypto";
import { ShownError } from "#/shared/i18n";
import type { ClipSession } from "./clip-session";
import { saveUnderKey } from "./save-under-key";
import { refusedForItsKey } from "../text/save-errors";

/** Runs a user action whose write goes through the tab's outbox (`ClipActions.actInTab`). */
type ActInTab = (fn: () => Promise<void>) => Promise<boolean>;

/** A slot of the clip's key and the opener that seals into it again. */
type KeptSlot = { slot: KeySlot; opener: SlotOpener };

/** Thrown when a passphrase given to keep the clip's passphrase slot doesn't open it. */
class WrongPassphrase extends Error {
  override name = "WrongPassphrase";
}

/** The clip's slot of `kind`, if it has one (the page keeps one of each). */
export const slotOfKind = (held: Pick<HeldKey, "slots">, kind: KeySlot["kind"]) =>
  held.slots.find((slot) => slot.kind === kind) ?? null;

/** Whether this tab can seal the clip's passphrase slot again without asking its passphrase. */
export function keepsPassphraseSlot(held: HeldKey): boolean {
  const slot = slotOfKind(held, "passphrase");
  const { opener } = held;
  return opener.kind === "passphrase" && opener.salt === slot?.salt && opener.keys.wrap !== null;
}

/**
 * The opener of the passphrase slot `slot`: the tab's own, when it opened the clip through it,
 * else one made from `passphrase` (asked for), which must open it. Throws `WrongPassphrase`
 * otherwise.
 */
async function passphraseOpenerOf(
  held: HeldKey,
  slot: KeySlot,
  slug: string,
  passphrase: string | null,
): Promise<SlotOpener> {
  if (keepsPassphraseSlot(held)) return held.opener;
  if (passphrase === null || slot.kind !== "passphrase") throw new WrongPassphrase();
  const keys = await passphraseSlotKeys(passphrase, slot.salt, slot.kdfIterations);
  const made: SlotOpener = { kind: "passphrase", salt: slot.salt, keys };
  if (!(await clipKeys.openSlot(slug, held.keyId, slot, made))) throw new WrongPassphrase();
  return made;
}

/** The slots a new key's plan makes for it: their slots, and the openers that open them. */
type MakeSlots = (clipKey: ClipKey, from: HeldKey) => Promise<MadeSlot[]>;

/**
 * Gives the clip a new key (`saveUnderKey`), decided from the key the tab holds: the slots `keep`
 * keeps of it, sealed again for the new key, and the ones `make` makes; the tab holds it opened
 * through the slot it was opened through, when kept, else through a new one of that slot's kind,
 * else through the first. Decided again from the clip's slots when another device added or revoked
 * one since. Words and files go along under the new key; the old one, and every slot left out,
 * open nothing of the clip from then on. Once it made a secret link, it says links shared before
 * stopped working (a notice). Resolves whether it did.
 */
function rekeyKeeping(
  session: ClipSession,
  actInTab: ActInTab,
  keep: (held: HeldKey) => Promise<KeptSlot[]>,
  make: MakeSlots,
) {
  const { state, slug } = session;
  return actInTab(async () => {
    await session.entries.mergeKnown();
    await state.serialize(async () => {
      // Of the plan last decided: a retry decides it again from the clip's slots.
      let madeLink = false;
      await saveUnderKey(session, async (held) => {
        if (!held) throw new ShownError((m) => m.api.refusals.encryption);
        const kept = await keep(held);
        const clipKey = await clipKeys.newClipKey();
        const sealed = await Promise.all(
          kept.map(({ slot, opener }) => clipKeys.slotFor(slug, clipKey, opener, slot.slotId)),
        );
        const made = await make(clipKey, held);
        madeLink = made.some((m) => m.slot.kind === "link");
        const openers = [...kept.map((k) => k.opener), ...made.map((m) => m.opener)];
        const opener =
          openers.find((o) => o.salt === held.opener.salt) ??
          openers.find((o) => o.kind === held.opener.kind) ??
          openers[0];
        if (!opener) throw new ShownError((m) => m.api.refusals.encryption);
        return { ...clipKey, opener, slots: [...sealed, ...made.map((m) => m.slot)] };
      });
      if (madeLink) state.notify((m) => m.clip.notice.linkRenewed, "info");
    });
  });
}

/**
 * Adds the slot `make` makes for the key the tab holds (`POST /api/clip/key-slots`), through the
 * tab's outbox: the clip keeps its key, and opens through the new slot too. Once another device
 * gave the clip another key (`refusedForItsKey`), it loads the clip and says so.
 */
function addSlot(
  session: ClipSession,
  actInTab: ActInTab,
  make: (held: HeldKey) => Promise<MadeSlot>,
  takeChanged: (clip: ClipMeta) => void,
) {
  const { state, slug, inTab, loader } = session;
  return actInTab(() =>
    state.serialize(async () => {
      const held = state.heldKey;
      const clip = state.clip;
      if (!held || !clip) throw new ShownError((m) => m.api.refusals.encryption);
      const { slot } = await make(held);
      const ref = { slug, createdAt: clip.createdAt };
      const body = { expectKeyId: held.keyId, slot };
      const res = await inTab
        .send(
          { kind: "encryption", toNewKey: false },
          () => (idempotencyKey) => api.addKeySlot(ref, body, { idempotencyKey }),
        )
        .catch(async (err: unknown) => {
          if (!refusedForItsKey(err)) throw err;
          await loader.reloadHoldingQueue();
          throw new ShownError((m) => m.api.refusals.encryption);
        });
      takeChanged(res.clip);
      // The same key, opened as before: its slots are the clip's now.
      if (state.heldKey?.keyId === held.keyId) state.setKey({ ...held, slots: res.clip.keySlots });
    }),
  );
}

/** What the clip's creator does to the ways an encrypted clip opens, as `ClipActions` runs it. */
export function keySlotActions(
  session: ClipSession,
  actInTab: ActInTab,
  takeChanged: (clip: ClipMeta) => void,
) {
  const { slug } = session;
  /**
   * A new secret link for the new key when the clip has one (`from`'s): links shared before stop
   * opening it, so whoever learned the old passphrase, or kept the old link, loses it too.
   */
  const newLinkIfAny = async (clipKey: ClipKey, from: HeldKey) =>
    slotOfKind(from, "link") ? [await clipKeys.newLinkSlot(slug, clipKey)] : [];
  return {
    /** Adds a passphrase slot to a clip only its secret link opened. */
    setPassphrase: (passphrase: string) =>
      addSlot(
        session,
        actInTab,
        (held) => clipKeys.newPassphraseSlot(slug, held, passphrase),
        takeChanged,
      ),

    /**
     * Replaces the passphrase under a new key, and the secret link, if any, with one of a new
     * secret: neither the old passphrase nor a link shared before opens the clip after.
     */
    changePassphrase: (passphrase: string) =>
      rekeyKeeping(
        session,
        actInTab,
        async () => [],
        async (clipKey, from) => [
          await clipKeys.newPassphraseSlot(slug, clipKey, passphrase),
          ...(await newLinkIfAny(clipKey, from)),
        ],
      ),

    /**
     * Removes the passphrase under a new key, kept by a secret link of a new secret alone: a link
     * shared before opens the clip no more than the passphrase does.
     */
    removePassphrase: () => rekeyKeeping(session, actInTab, async () => [], newLinkIfAny),

    /** Adds a secret link, of a new secret, beside the clip's passphrase. */
    addSecretLink: () =>
      addSlot(session, actInTab, (held) => clipKeys.newLinkSlot(slug, held), takeChanged),

    /**
     * Revokes the secret link under a new key, the passphrase kept: `passphrase` seals it again
     * when this tab didn't open the clip through it (`keepsPassphraseSlot`). Resolves "wrong",
     * changing nothing, when it doesn't open the passphrase's slot; else whether it did.
     */
    revokeSecretLink: async (passphrase: string | null): Promise<boolean | "wrong"> => {
      const held = session.state.heldKey;
      const slot = held && slotOfKind(held, "passphrase");
      let opener: SlotOpener | null = null;
      try {
        opener = held && slot && (await passphraseOpenerOf(held, slot, slug, passphrase));
      } catch (err) {
        if (err instanceof WrongPassphrase) return "wrong";
        throw err;
      }
      /**
       * The passphrase's slot as opened, decided again from the clip's slots: a slot another
       * device gave it since comes only with another key, which this change no longer applies to.
       */
      const keptPassphrase = async (from: HeldKey): Promise<KeptSlot[]> => {
        const kept = slotOfKind(from, "passphrase");
        return kept && opener && kept.salt === opener.salt ? [{ slot: kept, opener }] : [];
      };
      return rekeyKeeping(session, actInTab, keptPassphrase, async () => []);
    },
  };
}
