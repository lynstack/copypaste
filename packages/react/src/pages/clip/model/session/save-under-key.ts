import { clipKeys, linkKeys } from "#/entities/clip";
import {
  api,
  ApiError,
  type ClipFile,
  type ClipMeta,
  type EntryKey,
  type RekeyClipRequest,
} from "#/shared/api";
import { type HeldKey, tabKeys } from "#/shared/crypto";
import { ShownError } from "#/shared/i18n";
import { randomUuid } from "#/shared/lib";
import type { ClipSession } from "./clip-session";
import { isNextVersion } from "../../lib/clip-order";
import { encryptionOf, MAX_MERGE_ATTEMPTS, mergeAfterStale } from "../text/refused-save";
import { sealWithoutKeptBack, sendWithinStateCap } from "../text/text-sealing";
import { clipTakenBase } from "../text/whole-save";

/** Whether `clip` is still as the rekey of `sent` wrote it: the next version of the same clip. */
const writtenBy = (clip: ClipMeta, sent: { version: number; createdAt: string | null }) =>
  isNextVersion(clip, sent);

/**
 * The key `to` gives the clip, as a rekey sends it: its id, proof and slots, its entry key pair
 * `entryKey`, and each live file's own key wrapped again under it from `from`, the key it is
 * under now. A clip keyed from
 * unencrypted has no file keyed, as it may have no files (`filesBlockEncryption`).
 */
async function newKeyOf(
  to: HeldKey,
  entryKey: EntryKey,
  from: HeldKey | null,
  files: readonly ClipFile[],
) {
  const live = files.filter((f) => f.wrappedKey !== null);
  const rewrap = async (file: ClipFile, under: HeldKey) =>
    [file.id, await clipKeys.rewrapFileKey(under, to, file)] as const;
  const wrapped = from ? await Promise.all(live.map((f) => rewrap(f, from))) : [];
  return {
    keyId: to.keyId,
    keyProof: to.proof,
    keySlots: [...to.slots],
    fileKeys: Object.fromEntries(wrapped),
    entryKey,
  };
}

/**
 * The key a change of encryption gives the clip (null: none, turning encryption off), decided
 * from the key the tab holds and its slots (`from`, null for an unencrypted clip): asked again
 * once another device added or revoked a slot since.
 */
export type KeyPlan = (from: HeldKey | null) => Promise<HeldKey | null>;

/** The ids of the slots a change of encryption was decided from: none for an unencrypted clip. */
const slotIdsOf = (key: HeldKey | null) => (key?.slots ?? []).map((slot) => slot.slotId);

/**
 * Gives the clip the key `plan` decides (null: turns encryption off), with its whole text sealed
 * under it, and a new link in place of each of its read-only and write-only links (every link
 * shared before stops working), in one write through the tab's outbox (`POST /api/clip/key`),
 * naming the slots it was decided from, and takes the key with the response, so the tab never
 * shows the clip's new encryption without it. Sent over the version the text merged: when other
 * devices' saves commit first, or the clip's files or links changed, it loads the clip and tries
 * again; when its slots changed,
 * it loads the clip and asks `plan` again from them; once the name holds a clip made again, or one
 * under a key this tab doesn't hold, it loads the clip and gives up; refused while the clip holds
 * entries sent into it, it gives up and merges them (`EntryMerger`), for the change to be asked
 * again. One whose response was lost
 * is retried until it gets one; one whose response is a clip past the version it wrote (committed
 * before, with text committed since) takes the key and loads the clip. One refused or failed
 * schedules a save of what `toSave` changed as it went (`saveIfUnsaved`).
 */
export async function saveUnderKey(session: ClipSession, plan: KeyPlan) {
  const { state, slug, saver, loader, inTab } = session;
  const { doc } = state;
  // The encryption this change is made from: the server refuses it once another device changed it.
  const from = encryptionOf(state);
  let fromKey = state.heldKey;
  let held = await plan(fromKey);
  let proveNoMore = () => {};
  /** The key this change gives the clip, decided anew: what the tab waits on and proves. */
  const changingTo = (key: HeldKey | null) => {
    proveNoMore();
    // The clip as this change makes it is no other device's change: a fetch of it waits.
    state.setChangingKey({ key: key?.key ?? null, keyId: key?.keyId ?? null });
    // Taken perhaps before its response reaches the tab: the tab's requests prove it meanwhile.
    proveNoMore = key ? tabKeys().sending(slug, key) : () => {};
  };
  changingTo(held);
  try {
    for (let attempt = 1; ; attempt++) {
      const sent = doc.toSave();
      const base = clipTakenBase(sent);
      const made = await sealWithoutKeptBack(held, sent);
      // A new link in place of each of the clip's, under the new key: none outlives the old one.
      const entryKey = held && (await clipKeys.newEntryKey(held));
      const under = held && entryKey && { clipKey: held, entryPublicKey: entryKey.publicKey };
      const links = await Promise.all(
        (state.clip?.links ?? []).map((link) => linkKeys.newLink(link.kind, under)),
      );
      const body: RekeyClipRequest = {
        baseVersion: base.version,
        expectKeyId: from.keyId,
        expectSlotIds: slotIdsOf(fromKey),
        key: held && entryKey && (await newKeyOf(held, entryKey, fromKey, state.files)),
        content: made.content,
        saveId: randomUuid(),
        links: links.map(({ link }) => link),
      };
      const ref = { slug, createdAt: base.createdAt };
      try {
        const { res, sealed } = await sendWithinStateCap(made, ({ state: doc, snapshot }) =>
          inTab.send(
            { kind: "encryption", toNewKey: held !== null },
            () => (idempotencyKey) =>
              api.rekey(ref, { ...body, state: doc, snapshot }, { idempotencyKey }),
          ),
        );
        // Committed before, with text or changes committed since: the clip is loaded under it.
        if (!writtenBy(res.clip, sent)) {
          state.setKey(held);
          state.encryption.committedUnder(held);
          await loader.reloadHoldingQueue();
          return;
        }
        const answer = { created: false as const, clip: res.clip };
        // A response a newer version overtook (taken while it was in flight) changes nothing.
        if (state.applySaved(answer, { content: sealed.content, state: sealed.state ?? null })) {
          saver.recordSaved(sent, sealed, res.clip);
          state.setKey(held);
        }
        return;
      } catch (err) {
        // The name holds a clip made again since: loaded, and this change is not for it.
        if (err instanceof ApiError && err.code === "replaced") {
          await loader.reloadHoldingQueue();
          throw new ShownError((m) => m.clip.notice.encryptionMadeAgain);
        }
        // The clip is under a key this tab doesn't hold: another device changed its encryption.
        if (err instanceof ApiError && err.code === "keyRequired") {
          await loader.reloadHoldingQueue();
          throw new ShownError((m) => m.api.refusals.encryption);
        }
        const slotsChanged = err instanceof ApiError && err.code === "slotsChanged";
        // A slot added or revoked since: loaded, and the key decided again from its slots.
        if (slotsChanged && attempt < MAX_MERGE_ATTEMPTS) {
          await loader.reloadHoldingQueue();
          // Loaded under another key, the next try is refused for it (`encryption`).
          fromKey = state.heldKey;
          held = await plan(fromKey);
          changingTo(held);
          continue;
        }
        if (slotsChanged) throw new ShownError((m) => m.api.refusals.slotsChanged);
        const filesChanged = err instanceof ApiError && err.code === "filesChanged";
        const linksChanged = err instanceof ApiError && err.code === "linksChanged";
        // Files or links came or went since this device read them: the clip is loaded, and the
        // change is sent anew with the keys of the files it has now, and links in place of its.
        if ((filesChanged || linksChanged) && attempt < MAX_MERGE_ATTEMPTS) {
          await loader.reloadHoldingQueue();
          continue;
        }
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
    // Entries sent in since they were merged: merged once this change leaves the queue, for the
    // person to ask it again.
    if (err instanceof ApiError && err.code === "entriesPending")
      void session.entries.readAndMerge();
    throw err;
  } finally {
    state.setChangingKey(null);
    proveNoMore();
  }
}
