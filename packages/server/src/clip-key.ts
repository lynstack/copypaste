import {
  addKeySlotAsAuthorized,
  rekeyClipAsAuthorized,
  type AppliedRequest,
  type NewClipKey,
} from "@copypaste/db/queries";
import { type ClipWithoutText, uploadedFiles } from "@copypaste/db/rows";
import type { ClipRef, RekeyClipRequest } from "@copypaste/protocol/api";
import { findActiveClipWithoutText } from "./active-clip.ts";
import { wholeSaveBudgetOf } from "./address-budget.ts";
import { announce } from "./announce.ts";
import { assertCanWithKey, requesterOf } from "./clip-access.ts";
import { linkRowOf } from "./clip-links.ts";
import { toFile, toMeta } from "./clip-payloads.ts";
import { requireClip } from "./clip-ref.ts";
import { assertTextFits } from "./clip-save-checks.ts";
import { CHANGED, changeFreshClip } from "./fresh-clip.ts";
import { hashSecret } from "./hashed-secret.ts";
import { handle, json, refused, refusedByDatabase } from "./http.ts";
import { once } from "./idempotency.ts";
import { newKeySlot } from "./key-slots.ts";
import { parseAddKeySlotBody, parseClipRef, parseRekeyBody, readJson } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * The response to a change of `clip`'s key carried out before, with the clip as it is now (its
 * metadata, which its creator reads without its key), while `req` is still one who may change its
 * key (`changeEncryption`, refused otherwise). Its key's proof aside: the change was carried out
 * proving the key it replaced, and the key may have changed again since.
 */
function keyChangeAnswer(req: Request, clip: ClipWithoutText): Response {
  const requester = requesterOf(clip, req);
  assertCanWithKey("changeEncryption", clip, requester);
  const files = uploadedFiles(clip).map((f) => toFile(f));
  return json({ clip: toMeta(clip, files, requester.owner) });
}

/**
 * The change of its key `applied` names, returned again while the name holds the clip it was
 * made on; null otherwise, so the copy is handled as new.
 */
async function replayKeyChange(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  applied: AppliedRequest,
): Promise<Response | null> {
  const clip = await findActiveClipWithoutText(deps, req, ref.slug);
  return clip?.id === applied.clipId ? keyChangeAnswer(req, clip) : null;
}

/**
 * Adds a slot to an encrypted clip under the key it wraps (`AddKeySlotRequest`), its creator
 * proving that key, and tells its devices to load it. Carried out once per `Idempotency-Key`, when
 * the request carries one (without it, each copy is a new request): a retry, or a copy that finds
 * the slot added by its first copy, gets the clip as it is now; a slot whose id another request
 * gave the clip is refused (409).
 */
export const addKeySlot = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  const { expectKeyId, slot } = parseAddKeySlotBody(await readJson(req));
  const replay = (applied: AppliedRequest) => replayKeyChange(deps, req, ref, applied);
  return once(
    deps,
    req,
    ["add_key_slot"],
    async (idempotencyKey) => {
      const { outcome } = await changeFreshClip(
        deps,
        req,
        ref,
        "changeEncryption",
        async (clip, requester) => {
          const result = await addKeySlotAsAuthorized(
            deps.db(),
            clip,
            expectKeyId,
            newKeySlot(slot),
            idempotencyKey,
          );
          switch (result.status) {
            case "ok": {
              // On the channels of the clip it committed to, which a slot leaves as they were.
              announce(deps, ref.slug, result.clip, { event: "changed", payload: {} });
              // Adding a slot touches no file.
              const files = uploadedFiles(clip).map((f) => toFile(f));
              return json({ clip: toMeta(result.clip, files, requester.owner) });
            }
            case "changed":
              return CHANGED;
            case "gone":
              throw refused("notFound");
            case "encryption":
              throw refused("encryption");
            case "full":
              throw refused("keySlotsFull");
            // Another request's slot, its id reused: a fault of the device that sent it.
            case "slotTaken":
              throw refused("slotTaken");
            // A copy of this request added the slot first: responded to as a retry is.
            case "replayed":
              return "replayed" as const;
          }
        },
      );
      if (outcome !== "replayed") return outcome;
      return keyChangeAnswer(req, await requireClip(deps, req, ref));
    },
    replay,
  );
});

/**
 * The uploaded files of `clip`, as read before its rekey, that the rekey kept, each with its key
 * wrapped again under the new key: those `key` names. A clip whose encryption was turned off kept
 * none, as it may not have any (`filesBlockEncryption`).
 */
function filesRekeyed(clip: ClipWithoutText, key: NewClipKey | null) {
  if (key === null) return [];
  return uploadedFiles(clip).flatMap((f) => {
    const wrapped = key.fileKeys[f.id];
    return wrapped === undefined ? [] : [toFile({ ...f, wrapped_key: wrapped })];
  });
}

/**
 * Gives the clip a new key, or none, with its whole text sealed under it (`RekeyClipRequest`), its
 * creator proving the current key when it is encrypted, and tells its devices to load it. Its
 * text is held to the site's limit as a whole save's is. Carried out once per `Idempotency-Key`,
 * when the request carries one (without it, each copy is a new request): a retry gets the clip as
 * it is now.
 */
export const rekeyClip = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  const body = parseRekeyBody(await readJson(req));
  assertTextFits(body, body.key !== null, deps.siteLimits());
  return once(
    deps,
    req,
    ["rekey"],
    (idempotencyKey) => carryOutRekey(deps, req, ref, body, idempotencyKey),
    (applied) => replayKeyChange(deps, req, ref, applied),
  );
});

async function carryOutRekey(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  body: RekeyClipRequest,
  idempotencyKey: string | null,
) {
  const { key: sent } = body;
  const newKey: NewClipKey | null = sent && {
    keyId: sent.keyId,
    writeProofHash: hashSecret(sent.keyProof),
    slots: sent.keySlots.map(newKeySlot),
    fileKeys: sent.fileKeys,
    entryKey: {
      public_key: sent.entryKey.publicKey,
      private_key: sent.entryKey.wrappedPrivateKey,
    },
  };
  const links = body.links.map(linkRowOf);
  const text = {
    content: body.content,
    crdt_state: body.state ?? null,
    // Sent only with its state (`RekeyClipRequest`).
    crdt_snapshot: body.snapshot ?? null,
    last_save_id: body.saveId,
  };
  const { outcome, clip } = await changeFreshClip(
    deps,
    req,
    ref,
    "changeEncryption",
    async (clip, requester) => {
      // Over the version its text was sealed at: never retried over a newer one.
      const at = { ...clip, version: body.baseVersion };
      const expected = { keyId: body.expectKeyId, slotIds: body.expectSlotIds };
      const result = await rekeyClipAsAuthorized(
        deps.db(),
        at,
        expected,
        text,
        newKey,
        links,
        idempotencyKey,
        wholeSaveBudgetOf(deps, req),
      );
      switch (result.status) {
        case "ok":
          return toMeta(result.clip, filesRekeyed(clip, newKey), requester.owner);
        case "changed":
          return CHANGED;
        case "gone":
          throw refused("notFound");
        case "encryption":
          throw refused("encryption");
        // The whole text is sealed again: the device loads the clip and sends it again.
        case "stale":
          throw refused("stale");
        // A slot added or revoked since: the device decides again what to keep.
        case "slotsChanged":
          throw refused("slotsChanged");
        // Another kind of link given or turned off since: the device replaces them again.
        case "linksChanged":
          throw refused("linksChanged");
        case "filesChanged":
          throw refused("filesChanged");
        // Entries a key change would strand: a device merges or drops them first.
        case "entriesPending":
          throw refused("entriesPending");
        case "refused":
          throw refusedByDatabase(result);
      }
    },
  );
  // Conditional on the version the device sent, which is at most the clip's as read: committed,
  // the clip was at that version, its links as `clip` read them.
  announce(deps, ref.slug, clip, { event: "changed", payload: {} });
  return json({ clip: outcome });
}
