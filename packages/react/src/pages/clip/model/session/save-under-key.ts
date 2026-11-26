import { keyFieldsOf } from "#/entities/clip";
import { api, type ClipMeta } from "#/shared/api";
import type { SourcedKey } from "#/shared/crypto";
import { ShownError } from "#/shared/i18n";
import { randomUuid } from "#/shared/lib";
import type { ClipSession } from "./clip-session";
import { isNextVersion } from "../../lib/clip-order";
import { encryptionOf, mergeAfterStale } from "../text/refused-save";
import { sealWithoutKeptBack } from "../text/text-sealing";
import { clipTakenBase, wholeSaveBody } from "../text/whole-save";

/** Whether `clip` is still as the save of `sent` wrote it: the next version of the same clip. */
const writtenBy = (clip: ClipMeta, sent: { version: number; createdAt: string | null }) =>
  isNextVersion(clip, sent);

/**
 * Saves the text under `held` (null: plain) with the clip's encryption to match, through the tab's
 * outbox, and takes the key with the answer, so the tab never shows the clip's new encryption
 * without it. Saved over the version the text merged, like any save: when other devices' saves
 * land first, merges them and tries again. A save whose answer was lost goes again until
 * answered; one answered as carried out before (`replayed`) is taken as its own answer while the
 * clip is still at the version it wrote, else takes the key and loads the clip. One refused
 * or failed schedules a save of what `toSave` changed as it went (`saveIfUnsaved`).
 */
export async function saveUnderKey(session: ClipSession, held: SourcedKey | null) {
  const key = held?.key ?? null;
  const salt = held?.salt ?? null;
  const { state, slug, saver, loader, inTab } = session;
  const { doc } = state;
  // The encryption this change is made from: the server refuses it once another device changed it.
  const from = encryptionOf(state);
  // The clip as this change makes it is no other device's change: a fetch of it waits.
  state.setChangingKey({ key, salt });
  try {
    for (let attempt = 1; ; attempt++) {
      const sent = doc.toSave();
      const base = clipTakenBase(sent);
      const sealed = await sealWithoutKeptBack(held, sent, { keyCheck: true });
      const { lock } = sealed;
      const body = {
        ...wholeSaveBody(sealed, base, { saveId: randomUuid(), expectSalt: from.salt }),
        ...(lock
          ? { encrypted: true, salt: lock.salt, ...keyFieldsOf(lock) }
          : { encrypted: false }),
        keyCheck: sealed.keyCheck,
      };
      try {
        const res = await inTab.send(
          { kind: "encryption", turnsOn: key !== null },
          () => (idempotencyKey) => api.save(slug, body, { idempotencyKey }),
        );
        // Carried out before, with words or changes landed since: the clip is loaded under it.
        if (!res.created && res.replayed && !writtenBy(res.clip, sent)) {
          state.setKey(held);
          state.encryption.landedUnder(held);
          await loader.reloadHoldingQueue();
          return;
        }
        // An answer a newer version overtook (taken while it was on its way) changes nothing.
        if (state.applySaved(res, { content: sealed.content, state: sealed.state ?? null })) {
          saver.recordSaved(sent, sealed, res.clip);
          state.setKey(held);
        }
        return;
      } catch (err) {
        // Another device's change moved the version: merged from the refusal, or loaded.
        const round = { attempt, from, sent };
        const sendAgain = await mergeAfterStale(state, loader.reloadHoldingQueue, err, round);
        // A clip made again under the name is not the one this change was asked for.
        if (state.clip?.createdAt !== sent.createdAt) {
          throw new ShownError((m) => m.clip.notice.encryptionMadeAgain);
        }
        // The refetch found the clip under another key, or sealed: this change no longer applies.
        if (!sendAgain) {
          throw new ShownError((m) => m.api.refusals.encryption);
        }
      }
    }
  } catch (err) {
    // Refused or failed: what `toSave` changed as it went is saved as it is, as any change.
    session.saveIfUnsaved();
    throw err;
  } finally {
    state.setChangingKey(null);
  }
}
