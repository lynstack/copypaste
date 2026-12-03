import { type ClipKey, clipKeys } from "#/entities/clip";
import type { ClipSession } from "./clip-session";
import { saveUnderKey } from "./save-under-key";

/** Runs a user action whose write goes through the tab's outbox (`ClipActions.actInTab`). */
type ActInTab = (fn: () => Promise<void>) => Promise<boolean>;

/** Makes a slot of `clipKey` for the clip `slug`: how it is opened from now on. */
type MakeSlot = (slug: string, clipKey: ClipKey) => ReturnType<typeof clipKeys.newPassphraseSlot>;

/**
 * Encrypts the clip, or the clip to come, under a new clip key opened through the one slot
 * `makeSlot` makes, through the tab's outbox; text typed while it runs isn't in the save, so
 * autosave sends it next. Resolves whether it did.
 */
function encryptUnder(session: ClipSession, actInTab: ActInTab, makeSlot: MakeSlot) {
  const { state, slug } = session;
  return actInTab(async () => {
    // Before text is held back: entries sent as written merge as written.
    await session.entries.mergeKnown();
    await state.encryption.whileEncrypting(() =>
      state.serialize(async () => {
        const clipKey = await clipKeys.newClipKey();
        const { slot, opener } = await makeSlot(slug, clipKey);
        const held = { ...clipKey, opener, slots: [slot] };
        if (state.clip) await saveUnderKey(session, async () => held);
        else state.setKey(held);
      }),
    );
  });
}

/** Encrypts the clip under a new key, opened through a slot of `passphrase` (`encryptUnder`). */
export const encryptWithPassphrase = (
  session: ClipSession,
  actInTab: ActInTab,
  passphrase: string,
) =>
  encryptUnder(session, actInTab, (slug, clipKey) =>
    clipKeys.newPassphraseSlot(slug, clipKey, passphrase),
  );

/**
 * Encrypts the clip under a new key, opened through a slot of a new secret (`encryptUnder`): a
 * secret link, whose secret the clip's link carries from now on (`#name.k1<secret>`), so a link
 * without it no longer opens the clip.
 */
export const encryptAsSecretLink = (session: ClipSession, actInTab: ActInTab) =>
  encryptUnder(session, actInTab, (slug, clipKey) => clipKeys.newLinkSlot(slug, clipKey));

/** Turns encryption off, through the tab's outbox; resolves whether it did. */
export function turnEncryptionOff(session: ClipSession, actInTab: ActInTab) {
  const { state } = session;
  return actInTab(async () => {
    await session.entries.mergeKnown();
    await state.serialize(async () => {
      if (state.clip) await saveUnderKey(session, async () => null);
      else state.setKey(null);
    });
  });
}
