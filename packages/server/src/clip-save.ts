import type { Requester } from "@copypaste/core/access";
import { initialExpiry } from "@copypaste/core/expiry";
import {
  DATABASE_FULL_SHARE,
  fitsBroadcast,
  MAX_LOG_UPDATES,
  maxStoredCrdtStateBytes,
  offersLifetime,
} from "@copypaste/core/limits";
import {
  appendClipUpdateAsAuthorized,
  createClip,
  updateClipWithinBudget,
  findClipCatchUp,
  type AppliedRequest,
} from "@copypaste/db/queries";
import { type ClipRow, type ClipWithoutText, uploadedFiles } from "@copypaste/db/rows";
import { changesBurnAlone, type SaveClipBody } from "@copypaste/protocol/api";
import {
  findAndRenewActiveClip,
  findActiveClipWithoutText,
  requireActiveClipWithoutText,
} from "./active-clip.ts";
import { budgetOf, readBudgetOf, wholeSaveBudgetOf } from "./address-budget.ts";
import { announce } from "./announce.ts";
import { canReadText, requireRequesterWhoCan, requesterOf } from "./clip-access.ts";
import { ENTRIES_CHANGED } from "./clip-entries.ts";
import { lifetimeChange } from "./clip-lifetime.ts";
import { toFile, toMeta, toPayload } from "./clip-payloads.ts";
import { assertTextFits, checkUpdate, refusedAsBehind } from "./clip-save-checks.ts";
import { CHANGED, changeUntilSettled } from "./fresh-clip.ts";
import { hashSecret } from "./hashed-secret.ts";
import { handle, json, refused, refusedByDatabase } from "./http.ts";
import { onceWhenKeyed } from "./idempotency.ts";
import { newKeySlot } from "./key-slots.ts";
import type { ChannelSubject } from "./live-sync/channel-topics.ts";
import { creatorToken, isOwner } from "./owner-token.ts";
import { parseSaveBody, parseSlug, readJson, sentKeyProofHashes } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/** The size at which a database of `limitBytes` takes no new clip; null for one with no limit. */
const fullAtBytes = (limitBytes: number | null): number | null =>
  limitBytes === null ? null : Math.floor(limitBytes * DATABASE_FULL_SHARE);

/**
 * Saves the clip, as `SaveClipRequest` describes: creates it (201, with the owner token), updates
 * it, or appends a CRDT update to its text (returning `missed` and `log`). A save that must find
 * the clip and doesn't is refused `notFound`. A create that finds the name taken, at first or
 * meanwhile, is refused `nameTaken` with `createOnly`, `stale` with a CRDT state, and otherwise
 * replaces only the clip's text, over no version (`textSaveFromCreate`). A save naming an
 * `Idempotency-Key` it was carried out under is responded to from its record (`replaySave`).
 */
export const saveClip = handle(async (deps: ServerDeps, req: Request) => {
  const slug = parseSlug(req);
  const body = parseSaveBody(await readJson(req));
  return onceWhenKeyed(
    deps,
    req,
    ["create", "save"],
    (idempotencyKey) => carryOutSave(deps, req, slug, body, idempotencyKey),
    (applied) => replaySave(deps, req, slug, body, applied),
  );
});

/**
 * Responds again to a save carried out before, for its creator, while the name still holds the clip
 * it made or changed: a create as the first time, with the clip as it is now; a change with the
 * clip now, `replayed`, which may have moved past the version the save wrote, to a creator who may
 * still make it (`requireRequesterWhoCan`, refused otherwise). Null otherwise.
 */
async function replaySave(
  deps: ServerDeps,
  req: Request,
  slug: string,
  body: SaveClipBody,
  applied: AppliedRequest,
): Promise<Response | null> {
  // A create's response carries the clip whole, as it did the first time.
  if (body.createOnly) {
    const proofHashes = sentKeyProofHashes(req);
    const clip = await findAndRenewActiveClip(deps, req, slug, { proofHashes });
    if (!clip || clip.id !== applied.clipId || !isOwner(clip, req)) return null;
    const files = uploadedFiles(clip).map((f) => toFile(f));
    const { token } = creatorToken(req);
    return json({ created: true, clip: toPayload(clip, files, true), ownerToken: token }, 201);
  }
  const clip = await findActiveClipWithoutText(deps, req, slug);
  if (!clip || clip.id !== applied.clipId || !isOwner(clip, req)) return null;
  // As `checkUpdate` asked it first, so its creator still proves the key it saved under.
  requireRequesterWhoCan(clip, req, changesBurnAlone(body) ? "changeBurn" : "edit");
  const files = uploadedFiles(clip).map((f) => toFile(f));
  return json({ created: false, clip: toMeta(clip, files, true), replayed: true });
}

async function carryOutSave(
  deps: ServerDeps,
  req: Request,
  slug: string,
  body: SaveClipBody,
  idempotencyKey: string | null,
): Promise<Response> {
  let existing = await findActiveClipWithoutText(deps, req, slug);
  if (!existing && body.mustExist) throw refused("notFound");
  if (existing && body.update !== undefined) {
    return appendToText(deps, req, slug, existing, { ...body, update: body.update });
  }

  const limits = deps.siteLimits();
  if (!existing) {
    assertTextFits(body, body.encrypted ?? false, limits);
    const lifetime = body.ttlMinutes === undefined ? limits.defaultLifetime : body.ttlMinutes;
    if (!offersLifetime(limits, lifetime)) throw refused("lifetimeNotOffered");
    const { token, hash } = creatorToken(req);
    const slots = body.keySlots?.map(newKeySlot) ?? null;
    const created = await createClip(
      deps.db(),
      {
        slug,
        content: body.content ?? "",
        crdt_state: body.state ?? null,
        crdt_snapshot: body.snapshot ?? null,
        last_save_id: body.saveId ?? null,
        encrypted: body.encrypted ?? false,
        key_id: body.encrypted ? (body.keyId ?? null) : null,
        // Sent only beside the slots, to create an encrypted clip (`SaveClipRequest`).
        write_proof_hash: body.keyProof === undefined ? null : hashSecret(body.keyProof),
        key_slots: slots,
        entry_key: body.entryKey
          ? {
              public_key: body.entryKey.publicKey,
              private_key: body.entryKey.wrappedPrivateKey,
            }
          : null,
        burn_after_read: body.burnAfterRead ?? false,
        owner_token_hash: hash,
        ...lifetimeChange(initialExpiry(lifetime), limits),
      },
      idempotencyKey,
      {
        maxDatabaseBytes: fullAtBytes(deps.databaseSizeLimitBytes()),
        budget: budgetOf(deps, req),
      },
    );
    if (created.status === "refused") throw refusedByDatabase(created);
    if (created.status === "ok") {
      // Tabs already open on the unused name load the new clip, and join its own channel.
      announce(deps, slug, null, { event: "changed", payload: {} });
      // A clip just made holds no link, and no entry.
      const made = {
        ...created.clip,
        clip_key_slots: slots ?? [],
        clip_links: [],
        pending_entries: 0,
      };
      const clip = toPayload(made, [], true);
      return json({ created: true, clip, ownerToken: token }, 201);
    }
    // Someone created the same name concurrently: this becomes an update.
    existing = await requireActiveClipWithoutText(deps, req, slug);
  }

  // The create that made this clip, retried, is replayed by `once`.
  if (body.createOnly) throw refused("nameTaken");
  const update = body.mustExist ? body : textSaveFromCreate(body);

  // Optimistic concurrency: if the clip changed since the checks ran, re-check the new state,
  // owner included: the name may hold a clip made again since.
  const reread = () => requireActiveClipWithoutText(deps, req, slug);
  const saved = await changeUntilSettled(existing, reread, async (clip) => {
    const requester = requesterOf(clip, req);
    if (checkUpdate(clip, update, requester) === "behind") {
      const catchUp = await findClipCatchUp(deps.db(), clip.id, readBudgetOf(deps, req));
      throw refusedAsBehind(catchUp, update, requester);
    }
    assertTextFits(update, clip.encrypted, limits);
    const result = await updateClipWithinBudget(
      deps.db(),
      clip,
      {
        // Text saved without a state clears the stored one, which no longer matches it.
        ...(update.content !== undefined
          ? {
              content: update.content,
              crdt_state: update.state ?? null,
              crdt_snapshot: update.state !== undefined ? (update.snapshot ?? null) : null,
              last_save_id: update.saveId ?? null,
            }
          : {}),
        // Text replaces the clip's, every update folded in: saved over its base version, its doc
        // merged them; without a state it starts from a seed of its own, which no update fits.
        ...(update.content !== undefined ? { snapshot_version: clip.version + 1 } : {}),
        // Every change of the setting counts, its value new or not, so an older one sent over the
        // version before it can't commit after it.
        ...(update.burnAfterRead !== undefined
          ? { burn_after_read: update.burnAfterRead, burn_version: clip.burn_version + 1 }
          : {}),
      },
      idempotencyKey === null ? null : { key: idempotencyKey, kind: "save" },
      wholeSaveBudgetOf(deps, req),
    );
    if (result.status === "refused") throw refusedByDatabase(result);
    if (result.status !== "ok") return CHANGED;
    announceSave(deps, slug, clip, update, result.clip);
    // The update doesn't touch files, so the rows loaded with the clip are still current.
    const files = uploadedFiles(clip).map((f) => toFile(f));
    return json({ created: false, clip: toMeta(result.clip, files, requester.owner) });
  });
  return saved.outcome;
}

/**
 * Appends `body.update` to the clip's text over whatever others saved since its base, returning
 * those for the device to merge; checked as any text save, again if burn-after-read changed.
 */
async function appendToText(
  deps: ServerDeps,
  req: Request,
  slug: string,
  found: ClipWithoutText,
  body: SaveClipBody & { update: string },
) {
  const reread = () => requireActiveClipWithoutText(deps, req, slug);
  const appended = await changeUntilSettled(found, reread, async (clip) => {
    const requester = requesterOf(clip, req);
    // An append merges with whatever was saved since: it is never refused here as behind.
    checkUpdate(clip, body, requester);
    const result = await appendClipUpdateAsAuthorized(
      deps.db(),
      clip,
      {
        keyId: body.expectKeyId ?? null,
        after: body.baseVersion ?? clip.version,
        update: body.update,
        maxUpdates: MAX_LOG_UPDATES,
        maxBytes: maxStoredCrdtStateBytes(deps.siteLimits()),
        saveId: body.saveId ?? null,
        beside: body.besideSaveId ?? null,
        entries: body.entries ?? null,
      },
      budgetOf(deps, req),
      readBudgetOf(deps, req),
    );
    switch (result.status) {
      case "ok": {
        // On the channels of the clip it committed to: its read links may have moved them since
        // `clip` was read, which an append isn't conditional on.
        announceSave(deps, slug, result.clip, body, result.clip);
        // The entries it merged are the clip's no more: its other devices read them again.
        if (body.entries) announce(deps, slug, result.clip, ENTRIES_CHANGED);
        // Not `clip`'s: the append isn't conditional on its version, and files move it.
        const files = uploadedFiles(result.clip).map((f) => toFile(f));
        return json({
          created: false,
          clip: toMeta(result.clip, files, requester.owner),
          missed: result.missed.map((u) => u.crdt_update),
          log: result.log,
        });
      }
      case "changed":
        return CHANGED;
      case "gone":
        throw refused("notFound");
      case "encryption":
        throw refused("encryption");
      // Nothing is stored behind the state: the device catches up and sends again.
      case "behind":
        throw refusedAsBehind(result.clip, body, requester);
      case "full":
        throw refused("logFull");
      case "entriesChanged":
        throw refused("entriesChanged");
      case "refused":
        throw refusedByDatabase(result);
    }
  });
  return appended.outcome;
}

/**
 * A create that found the clip made elsewhere only replaces its text, under the key it meant: its
 * settings were for a new clip. With a CRDT state it is stale: its device merges and saves again.
 */
function textSaveFromCreate(body: SaveClipBody): SaveClipBody {
  if (body.state !== undefined) throw refused("stale");
  const expectKeyId = body.encrypted ? (body.keyId ?? null) : null;
  return { content: body.content, expectKeyId, saveId: body.saveId };
}

/**
 * Any device on a clip's events channel, as `announceSave` takes it: granted on an encrypted clip
 * only with its key's proof (one proving none hears its notices, `noticeOf`), and to anyone else
 * on any other clip it lets sync.
 */
const ON_THE_CHANNEL: Requester = { owner: false, provesKey: true };

/**
 * Tells the clip's devices, on the channels of `joined`, which they joined: a change of
 * burn-after-read for them to fetch (and join the clip's channel again), or a text save with the
 * update or snapshot it stored, to merge without fetching when it fits one message. `joined` is
 * the clip as the save found it, its read links included: for a save made at a version, the clip
 * read before it, as every write of its links moves the version; for an append, which is not, the
 * clip it committed to, its channels the same before and after.
 */
function announceSave(
  deps: ServerDeps,
  slug: string,
  joined: NonNullable<ChannelSubject["clip"]>,
  body: SaveClipBody,
  saved: Pick<ClipRow, "version" | "encrypted" | "burn_after_read" | "created_at">,
) {
  if (body.burnAfterRead !== undefined) {
    announce(deps, slug, joined, { event: "changed", payload: {} });
    return;
  }
  if (body.content === undefined && body.update === undefined) return;
  // A burn-after-read clip's tabs take no text from its channel: it hears only that it moved.
  const readable = canReadText(saved, ON_THE_CHANNEL);
  const update =
    readable && body.update !== undefined && fitsBroadcast(body.update) ? body.update : undefined;
  const snapshot = readable && body.content !== undefined ? body.snapshot : undefined;
  const payload = {
    version: saved.version,
    createdAt: saved.created_at,
    encrypted: saved.encrypted,
    ...(update !== undefined ? { update } : {}),
    ...(snapshot !== undefined ? { snapshot } : {}),
  };
  announce(deps, slug, joined, { event: "saved", payload });
}
