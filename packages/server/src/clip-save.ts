import { initialExpiry } from "@copypaste/core/expiry";
import {
  fitsBroadcast,
  MAX_LOG_UPDATES,
  MAX_STORED_CRDT_STATE_BYTES,
  offersLifetime,
  sealedBase64Bytes,
  type SiteLimits,
} from "@copypaste/core/limits";
import { textFits } from "@copypaste/core/text-size";
import {
  appendClipUpdateAsAuthorized,
  createClip,
  updateClipAtVersion,
  findClipCatchUp,
  type AppliedRequest,
} from "@copypaste/db/queries";
import { type ClipRow, type ClipWithoutText, uploadedFiles } from "@copypaste/db/rows";
import type { SaveClipBody } from "@copypaste/protocol/api";
import {
  findAndRenewActiveClip,
  findActiveClipWithoutText,
  requireActiveClipWithoutText,
} from "./active-clip.ts";
import { announce } from "./announce.ts";
import { canReadText } from "./clip-access.ts";
import { lifetimeChange } from "./clip-lifetime.ts";
import { toFile, toMeta, toPayload } from "./clip-payloads.ts";
import { changesKey, checkUpdate, refusedAsBehind } from "./clip-save-checks.ts";
import { CHANGED, changeUntilSettled } from "./fresh-clip.ts";
import { handle, json, refused, refusedByDatabase } from "./http.ts";
import { once } from "./idempotency.ts";
import { creatorToken, isOwner } from "./owner-token.ts";
import { parseSaveBody, parseSlug, readJson } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Saves the clip, as `SaveClipRequest` describes: creates it (201, with the owner token), updates
 * it, or appends a CRDT update to its text (answering `missed` and `log`). A create that finds the
 * name taken meanwhile replaces only its text (`textSaveFromCreate`). A save naming an
 * `Idempotency-Key` it was carried out under is answered again (`replaySave`).
 */
export const saveClip = handle(async (deps: ServerDeps, req: Request) => {
  const slug = parseSlug(req);
  const body = parseSaveBody(await readJson(req));
  return once(
    deps,
    req,
    (key) => carryOutSave(deps, req, slug, body, key),
    (applied) => replaySave(deps, req, slug, body, applied),
  );
});

/**
 * Answers a save carried out before, for its creator, while the name still holds the clip it
 * made or changed: a create as it was answered, with the clip as it is now; a change with the clip
 * now, `replayed`, which may have moved past the version the save wrote. Null otherwise.
 */
async function replaySave(
  deps: ServerDeps,
  req: Request,
  slug: string,
  body: SaveClipBody,
  applied: AppliedRequest,
): Promise<Response | null> {
  // A create is answered with the clip whole, as it was the first time.
  if (body.createOnly) {
    const clip = await findAndRenewActiveClip(deps, slug);
    if (!clip || clip.id !== applied.clipId || !isOwner(clip, req)) return null;
    const files = uploadedFiles(clip).map((f) => toFile(f));
    const { token } = creatorToken(req);
    return json({ created: true, clip: toPayload(clip, files, true), ownerToken: token }, 201);
  }
  const clip = await findActiveClipWithoutText(deps, slug);
  if (!clip || clip.id !== applied.clipId || !isOwner(clip, req)) return null;
  const files = uploadedFiles(clip).map((f) => toFile(f));
  return json({ created: false, clip: toMeta(clip, files, true), replayed: true });
}

async function carryOutSave(
  deps: ServerDeps,
  req: Request,
  slug: string,
  body: SaveClipBody,
  key: string | null,
): Promise<Response> {
  let existing = await findActiveClipWithoutText(deps, slug);
  if (!existing && body.mustExist) throw refused("notFound");
  if (existing && body.update !== undefined) {
    return appendToText(deps, req, slug, existing, { ...body, update: body.update });
  }

  const limits = deps.siteLimits();
  if (!existing) {
    assertTextFits(body.content, body.encrypted ?? false, limits);
    const lifetime = body.ttlMinutes === undefined ? limits.defaultLifetime : body.ttlMinutes;
    if (!offersLifetime(limits, lifetime)) throw refused("lifetimeNotOffered");
    const { token, hash } = creatorToken(req);
    const created = await createClip(
      deps.db(),
      {
        slug,
        content: body.content ?? "",
        crdt_state: body.state ?? null,
        crdt_snapshot: body.snapshot ?? null,
        last_save_id: body.saveId ?? null,
        encrypted: body.encrypted ?? false,
        salt: body.encrypted ? (body.salt ?? null) : null,
        key_check: body.encrypted ? body.keyCheck : null,
        // The request's schema drops them from a plain clip's body.
        key_kind: body.keyKind ?? null,
        kdf_iterations: body.kdfIterations ?? null,
        burn_after_read: body.burnAfterRead ?? false,
        owner_token_hash: hash,
        ...lifetimeChange(initialExpiry(lifetime), limits),
      },
      key,
    );
    if (created) {
      // Tabs already open on the unused name load the new clip, and join its own channel.
      announce(deps, slug, null, { event: "changed", payload: {} });
      return json({ created: true, clip: toPayload(created, [], true), ownerToken: token }, 201);
    }
    // Someone created the same name concurrently: this becomes an update.
    existing = await requireActiveClipWithoutText(deps, slug);
  }

  // The create that made this clip, sent again, is answered by `once`.
  if (body.createOnly) throw refused("nameTaken");
  const update = body.mustExist ? body : textSaveFromCreate(body);

  // Optimistic concurrency: if the clip changed since the checks ran, re-check the new state,
  // owner included: the name may hold a clip made again since.
  const reread = () => requireActiveClipWithoutText(deps, slug);
  const saved = await changeUntilSettled(existing, reread, async (clip) => {
    const owner = isOwner(clip, req);
    if (checkUpdate(clip, update, owner) === "behind") {
      throw refusedAsBehind(await findClipCatchUp(deps.db(), clip.id), update, owner);
    }
    const encrypted = update.encrypted ?? clip.encrypted;
    const keyChanged = changesKey(clip, update);
    // Made with the key, so it changes with it, and only with it: a key check sent beside the
    // same key (which anyone who may edit can send) would no longer be the content's.
    const keyCheck = keyChanged ? update.keyCheck : clip.key_check;
    assertTextFits(update.content, encrypted, limits);
    const result = await updateClipAtVersion(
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
        // version before it can't land after it.
        ...(update.burnAfterRead !== undefined
          ? { burn_after_read: update.burnAfterRead, burn_version: clip.burn_version + 1 }
          : {}),
        encrypted,
        salt: encrypted ? (update.salt ?? clip.salt) : null,
        key_check: encrypted ? keyCheck : null,
        // How the key is made goes with the key, as its check does.
        ...(keyChanged
          ? { key_kind: update.keyKind ?? null, kdf_iterations: update.kdfIterations ?? null }
          : {}),
      },
      key,
    );
    // The database's own check on files, for a file registered after `checkUpdate` ran.
    if (result.status === "refused") throw refusedByDatabase(result);
    if (result.status !== "ok") return CHANGED;
    announceSave(deps, slug, clip, update, result.clip);
    // The update doesn't touch files, so the rows loaded with the clip are still current.
    const files = uploadedFiles(clip).map((f) => toFile(f));
    return json({ created: false, clip: toMeta(result.clip, files, owner) });
  });
  return saved.outcome;
}

/**
 * Appends `body.update` to the clip's text over whatever others saved since its base, answering
 * those for the device to merge; checked as any text save, again if burn-after-read changed.
 */
async function appendToText(
  deps: ServerDeps,
  req: Request,
  slug: string,
  found: ClipWithoutText,
  body: SaveClipBody & { update: string },
) {
  const reread = () => requireActiveClipWithoutText(deps, slug);
  const appended = await changeUntilSettled(found, reread, async (clip) => {
    const owner = isOwner(clip, req);
    // An append merges with whatever was saved since: it is never refused here as behind.
    checkUpdate(clip, body, owner);
    const result = await appendClipUpdateAsAuthorized(deps.db(), clip, {
      salt: body.expectSalt ?? null,
      after: body.baseVersion ?? clip.version,
      update: body.update,
      maxUpdates: MAX_LOG_UPDATES,
      maxBytes: MAX_STORED_CRDT_STATE_BYTES,
      saveId: body.saveId ?? null,
      beside: body.besideSaveId ?? null,
    });
    switch (result.status) {
      case "ok": {
        announceSave(deps, slug, clip, body, result.clip);
        // Not `clip`'s: the append isn't conditional on its version, and files move it.
        const files = uploadedFiles(result.clip).map((f) => toFile(f));
        return json({
          created: false,
          clip: toMeta(result.clip, files, owner),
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
        throw refusedAsBehind(result.clip, body, owner);
      case "full":
        throw refused("logFull");
    }
  });
  return appended.outcome;
}

/**
 * The site's text limit is on the plaintext. The schema took content up to any site's most, so
 * it is held here to this site's, as the plaintext or as its ciphertext once the clip's
 * encryption is known.
 */
function assertTextFits(content: string | undefined, encrypted: boolean, limits: SiteLimits) {
  if (content === undefined) return;
  const fits = encrypted
    ? content.length <= sealedBase64Bytes(limits.maxTextBytes)
    : textFits(content, limits.maxTextBytes);
  if (!fits) throw refused("tooLarge");
}

/**
 * A create that found the clip made elsewhere only replaces its text, under the key it meant: its
 * settings were for a new clip. With a CRDT state it is stale: its device merges and saves again.
 */
function textSaveFromCreate(body: SaveClipBody): SaveClipBody {
  if (body.state !== undefined) throw refused("stale");
  const expectSalt = body.encrypted ? (body.salt ?? null) : null;
  return { content: body.content, expectSalt, saveId: body.saveId, keyCheck: null };
}

/**
 * Tells the clip's devices, on the channel of the clip `before` the save, which they joined: a
 * setting change for them to fetch (and join the clip's channel again), or a text save with the
 * update or snapshot it stored, to merge without fetching when it fits one message.
 */
function announceSave(
  deps: ServerDeps,
  slug: string,
  before: Pick<ClipRow, "id" | "burn_after_read">,
  body: SaveClipBody,
  saved: Pick<ClipRow, "version" | "encrypted" | "burn_after_read" | "created_at">,
) {
  if (body.burnAfterRead !== undefined || body.encrypted !== undefined) {
    announce(deps, slug, before, { event: "changed", payload: {} });
    return;
  }
  if (body.content === undefined && body.update === undefined) return;
  // A burn-after-read clip's tabs take no text from its channel: it hears only that it moved.
  const readable = canReadText(saved, false);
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
  announce(deps, slug, before, { event: "saved", payload });
}
