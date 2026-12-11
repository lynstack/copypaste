import { MAX_SLOTS_OF_KIND } from "@copypaste/core/limits";
import { RekeyClipRequest } from "@copypaste/protocol/api";
import * as v from "valibot";
import type * as SharedApi from "#/shared/api";
import { maxStoredCrdtStateBytes } from "#/shared/config";
import { serverAnnounce } from "./fake-realtime";
import { fakeServer } from "./fake-server";
import { savedElsewhere } from "./fake-server-text";
import { holdLinks, metaOf, world } from "./fake-world";

/** What names a change, as the API's calls take it. */
type Named = Parameters<typeof SharedApi.api.remove>[1];

/**
 * The changes of a clip's key, backed by `world`, as the server's routes take them
 * (`packages/server/src/clip-key.ts`), each carried out once per `Idempotency-Key`.
 */
export function fakeKeyChanges(actual: typeof SharedApi) {
  const server = fakeServer(actual);
  const { current, refuse, failWith, assertSameClip, assertCan, assertCanWithKey } = server;
  const { once, carriedOut } = server;
  /** Like the server: the change of its key on the clip's channel, for its devices to load. */
  const announceChanged = (clip: SharedApi.ClipPayload) =>
    serverAnnounce({ event: "changed", payload: {} }, clip);
  /** Once `world.loseNextAnswer` asks: the change committed, but its response never arrives. */
  const loseAnswerIfAsked = () => {
    if (!world.loseNextAnswer) return;
    world.loseNextAnswer = false;
    throw new actual.ApiError(0, "offline");
  };
  /**
   * Like the server's `replayKeyChange`: the clip as it is now while it is the one changed, to a
   * requester that may still change its key, its proof aside.
   */
  const replay = (done: { createdAt: string }) => {
    if (world.clip?.createdAt !== done.createdAt) return null;
    assertCanWithKey("changeEncryption");
    return { clip: metaOf(current()) };
  };

  return {
    /**
     * Mirrors `rekey_clip_as_authorized`: under the key it names, at the version its text was
     * sealed at, with exactly the slots it names, a new link in place of each of the clip's (of the
     * same kinds, else "linksChanged"), each live file's key wrapped again; an
     * unencrypted clip keyed, or a keyed one made unencrypted, with no files (the clips' trigger).
     * Its whole text replaces the clip's. It counts as a save of the text: another device's
     * (`world.savedFirst`) commits first, a test's refusals (`staleSaves`, `slotsChangedRekeys`,
     * `linksChangedRekeys`, `failSave`) refuse it, and one carried out counts in `saves`.
     */
    rekey: async (ref: SharedApi.ClipRef, body: SharedApi.RekeyClipRequest, named: Named) => {
      world.rekeys.push(body);
      // As the route parses it (`parseRekeyBody`): a body it would refuse as malformed fails here.
      v.parse(RekeyClipRequest, body);
      // Like the route's `assertTextFits`, as far as the state goes: before the clip is read.
      if ((body.state ?? "").length > maxStoredCrdtStateBytes(world.siteLimits)) {
        actual.siteLimits.refusedWith("tooLarge");
        throw new actual.ApiError(413, "refused", { code: "tooLarge" });
      }
      // A 5xx is returned as is, never a stored response, even when an earlier attempt of the
      // write committed.
      if (world.failSave && world.failSave >= 500) {
        throw failWith(world.failSave, world.failSaveRetryAfterMs);
      }
      return once(
        named.idempotencyKey,
        ["rekey"],
        async () => {
          const first = world.clip && world.savedFirst.shift();
          if (first) world.clip = savedElsewhere(first);
          const clip = current();
          assertSameClip(ref);
          assertCan("changeEncryption");
          const { key } = body;
          if (clip.keyId !== body.expectKeyId) throw refuse("encryption");
          const slotIds = clip.keySlots.map((s) => s.slotId).toSorted();
          const forcedSlots = world.slotsChangedRekeys > 0;
          if (forcedSlots) world.slotsChangedRekeys--;
          const otherSlots = slotIds.join() !== body.expectSlotIds.toSorted().join();
          if (forcedSlots || otherSlots) throw refuse("slotsChanged");
          const forcedStale = world.staleSaves > 0;
          if (forcedStale) world.staleSaves--;
          if (forcedStale || clip.version !== body.baseVersion) throw refuse("stale");
          const kindsOf = (links: readonly { kind: string }[]) =>
            links
              .map((l) => l.kind)
              .toSorted()
              .join();
          const forcedLinks = world.linksChangedRekeys > 0;
          if (forcedLinks) world.linksChangedRekeys--;
          const otherLinks = kindsOf(world.links) !== kindsOf(body.links);
          if (forcedLinks || otherLinks) throw refuse("linksChanged");
          if (world.failSave) throw failWith(world.failSave, world.failSaveRetryAfterMs);
          const fileIds = clip.files.map((f) => f.id).toSorted();
          const keyed = Object.keys(key?.fileKeys ?? {}).toSorted();
          if (key && fileIds.join() !== keyed.join()) throw refuse("filesChanged");
          // Like the server: entries a key change would strand are merged or dropped first.
          if (world.entries.length > 0) throw refuse("entriesPending");
          // Its whole text is spent, whatever it replaces (`clip_change_written`).
          if (world.addressRewroteItsDay) throw refuse("addressBudgetSpent");
          // Mirrors `clips_encryption_changes_without_files`: encryption turned on or off.
          const turned = clip.encrypted !== (key !== null);
          if (turned && clip.files.length > 0) throw refuse("filesBlockEncryption");
          if (key) world.proofs.set(key.keyId, key.keyProof);
          if (key) world.entryKeys.set(key.keyId, key.entryKey);
          world.log = [];
          world.snapshotVersion = clip.version + 1;
          world.stateWrite = {
            version: clip.version + 1,
            content: body.content,
            state: body.state ?? null,
          };
          world.clip = {
            ...clip,
            content: body.content,
            state: body.state ?? null,
            updates: [],
            encrypted: key !== null,
            keyId: key?.keyId ?? null,
            keySlots: key ? [...key.keySlots] : [],
            files: clip.files.map((f) => ({ ...f, wrappedKey: key?.fileKeys[f.id] ?? null })),
            version: clip.version + 1,
          };
          // Its links went with its key (`clips_drop_links`): each replaced, as sent.
          world.readSlots.clear();
          world.entryKeyMacs.clear();
          holdLinks(
            body.links.map(({ linkId, kind, secret, readSlot, entryKeyMac }) => {
              if (readSlot !== null) world.readSlots.set(linkId, readSlot);
              if (entryKeyMac !== null) world.entryKeyMacs.set(linkId, entryKeyMac);
              return { linkId, kind, secret, keyId: key?.keyId ?? null };
            }),
          );
          world.lastSave = { id: body.saveId, version: clip.version + 1 };
          world.saves++;
          carriedOut(named.idempotencyKey, { kind: "rekey", createdAt: clip.createdAt });
          await world.settingGate;
          announceChanged(clip);
          loseAnswerIfAsked();
          return { clip: metaOf(world.clip) };
        },
        replay,
      );
    },

    /**
     * Mirrors `add_key_slot_as_authorized`: a slot under the key it names, of an encrypted clip,
     * within `MAX_SLOTS_OF_KIND` slots of each kind.
     */
    addKeySlot: (ref: SharedApi.ClipRef, body: SharedApi.AddKeySlotRequest, named: Named) =>
      once(
        named.idempotencyKey,
        ["add_key_slot"],
        async () => {
          const clip = current();
          assertSameClip(ref);
          assertCan("changeEncryption");
          if (!clip.encrypted || clip.keyId !== body.expectKeyId) throw refuse("encryption");
          const { slot } = body;
          const ofKind = clip.keySlots.filter((s) => s.kind === slot.kind).length;
          if (ofKind >= MAX_SLOTS_OF_KIND[slot.kind]) {
            throw refuse("keySlotsFull");
          }
          world.clip = { ...clip, keySlots: [...clip.keySlots, slot], version: clip.version + 1 };
          carriedOut(named.idempotencyKey, { kind: "add_key_slot", createdAt: clip.createdAt });
          announceChanged(clip);
          loseAnswerIfAsked();
          return { clip: metaOf(world.clip) };
        },
        replay,
      ),
  };
}
