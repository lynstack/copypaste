import { BURN_FILE_GRACE_MS, burnedFilesUntil } from "@copypaste/core/limits";
import { burnOnReveal, type AppliedRequest } from "@copypaste/db/queries";
import { type RevealedClip, type WholeClip, uploadedFiles } from "@copypaste/db/rows";
import type { ClipRef } from "@copypaste/protocol/api";
import { readBudgetOf } from "./address-budget.ts";
import { announce } from "./announce.ts";
import { assertCan, canReadText, requesterOf } from "./clip-access.ts";
import { signedFileUrl, toFile, toPayload } from "./clip-payloads.ts";
import { requireAndRenewWholeClip } from "./clip-ref.ts";
import { handle, json, refused, refusedByDatabase } from "./http.ts";
import { once } from "./idempotency.ts";
import { parseClipRef, parseRevealBody, readJson, sentKeyProofHashes } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/** Download links outlive a burned clip by this long, enough to fetch the files. */
const GRACE_SECONDS = BURN_FILE_GRACE_MS / 1000;

/** Download links by file id. */
type Links = ReadonlyMap<string, string>;

/**
 * A link for each of `clip`'s files; throws the refusal `filesOff` for a clip holding one on a
 * host that runs without a file store, so the clip stays unread instead of burning with files
 * no one can fetch.
 */
async function downloadLinks(deps: ServerDeps, clip: WholeClip): Promise<Links> {
  return new Map(
    await Promise.all(
      uploadedFiles(clip).map(
        async (f) => [f.id, await signedFileUrl(deps, f.storage_path, GRACE_SECONDS)] as const,
      ),
    ),
  );
}

/**
 * Links for a burned clip's files, each lasting `seconds`: those signed before the burn, and one
 * for any file confirmed since. A failure there leaves that file without a link rather than lose
 * the burned text.
 */
async function burnedLinks(
  deps: ServerDeps,
  burned: RevealedClip,
  signed: Links,
  seconds = GRACE_SECONDS,
): Promise<Links> {
  const links = new Map(signed);
  for (const f of uploadedFiles(burned)) {
    if (links.has(f.id)) continue;
    try {
      links.set(f.id, await signedFileUrl(deps, f.storage_path, seconds));
    } catch (err) {
      deps.log("burn_link_failed", { error: err });
    }
  }
  return links;
}

function payload(clip: RevealedClip | WholeClip, owner: boolean, links: Links) {
  const files = uploadedFiles(clip).map((f) => toFile(f, links.get(f.id)));
  return toPayload(clip, files, owner);
}

/**
 * Reveals a burn-after-read clip, deleting it for the one request that wins (`burned: true`;
 * later ones are refused as `alreadyRevealed`, but that request retried under its
 * `Idempotency-Key`, which a reveal requires (400 without one), gets the clip as it burned, while
 * its files can be fetched). A requester who may read the text unrevealed (its creator, or anyone
 * on a clip that isn't one) gets it unburned, `burned: false`, as does a reader whose clip had
 * burn-after-read turned off before the burn. An encrypted clip is revealed only to a request
 * proving its key (`keyRequired` otherwise, burning nothing). The burn is conditional on the key
 * the reader checked its passphrase against (`expectKeyId`): under another since, it is refused
 * as "encryption", deleting nothing; and on it still being live: one that expired before the
 * burn is refused as `notFound`. One holding files, on a host that runs without a file store, is
 * refused as `filesOff`, burning nothing. A POST, so link-preview bots that only GET never burn
 * it.
 */
export const revealClip = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  const { expectKeyId } = parseRevealBody(await readJson(req));
  return once(
    deps,
    req,
    ["reveal"],
    (idempotencyKey) => carryOutReveal(deps, req, ref, expectKeyId, idempotencyKey),
    (applied) => replayBurn(deps, ref.slug, applied),
  );
});

/** The burn `applied` names, returned again from the clip as it burned; null for any other. */
async function replayBurn(
  deps: ServerDeps,
  slug: string,
  applied: AppliedRequest,
): Promise<Response | null> {
  // The result `burn_on_reveal` kept is the clip as `burnOnReveal` returns it.
  const burned = applied.answer as RevealedClip | null;
  if (burned?.slug !== slug || burned.id !== applied.clipId) return null;
  // Links that end with the files, not a grace's length past this copy.
  const left = Math.floor((Date.parse(burned.files_deleted_after ?? "") - Date.now()) / 1000);
  const links = left > 0 ? await burnedLinks(deps, burned, new Map(), left) : new Map();
  return json({ clip: payload(burned, false, links), burned: true });
}

async function carryOutReveal(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  expectKeyId: string | null,
  idempotencyKey: string,
) {
  // The reader saw a sealed clip; one made again under the name since is not the one to burn.
  const clip = await requireAndRenewWholeClip(deps, req, ref, sentKeyProofHashes(req));
  const requester = requesterOf(clip, req);
  // An encrypted clip opens to whoever proves its key, and burns for no one else.
  assertCan("reveal", clip, requester);
  // Signed before the burn, so a storage failure leaves the clip unread instead of lost.
  const links = await downloadLinks(deps, clip);

  if (canReadText(clip, requester)) {
    return json({ clip: payload(clip, requester.owner, links), burned: false });
  }

  // Atomic: only the request that actually deletes the clip gets it, as it was deleted.
  const result = await burnOnReveal(
    deps.db(),
    clip.id,
    expectKeyId,
    new Date(burnedFilesUntil(Date.now())),
    idempotencyKey,
    readBudgetOf(deps, req),
  );
  if (result.status === "refused") throw refusedByDatabase(result);
  if (result.status === "gone") throw refused("alreadyRevealed");
  const burned = result.clip;
  const fileLinks = await burnedLinks(deps, burned, links);
  // The creator turned burn-after-read off after this read: an ordinary clip now.
  if (!burned.burn_after_read) {
    return json({ clip: payload(burned, false, fileLinks), burned: false });
  }
  announce(deps, ref.slug, burned, { event: "deleted", payload: { revealed: true } });
  return json({ clip: payload(burned, false, fileLinks), burned: true });
}
