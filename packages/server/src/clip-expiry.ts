import type { RefusableAction, Requester } from "@copypaste/core/access";
import { extendedExpiry, initialExpiry } from "@copypaste/core/expiry";
import { longestLifetime, offersLifetime, type SiteLimits } from "@copypaste/core/limits";
import { updateClipAtVersion } from "@copypaste/db/queries";
import { type ClipRow, type ClipWithoutText, uploadedFiles } from "@copypaste/db/rows";
import type { ChangeExpiryRequest, ClipRef } from "@copypaste/protocol/api";
import { findActiveClipWithoutText } from "./active-clip.ts";
import { announce } from "./announce.ts";
import { assertCan, requireRequesterWhoCan } from "./clip-access.ts";
import { lifetimeChange } from "./clip-lifetime.ts";
import { toFile, toMeta } from "./clip-payloads.ts";
import { changeFreshClip } from "./fresh-clip.ts";
import { handle, json, refused } from "./http.ts";
import { once } from "./idempotency.ts";
import { parseExtendBody, readJson, parseClipRef } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/** What a change of the expiry is asked as: a new lifetime, as both. */
const EXPIRY: RefusableAction[] = ["extend"];
const EXPIRY_AND_LIFETIME: RefusableAction[] = ["extend", "changeLifetime"];

/**
 * Adds time to a clip, or (creator only) gives it a new lifetime from now, moving its
 * version on like any other change, so a read from before it is told apart. A change retried
 * under the `Idempotency-Key` it was carried out under gets the clip as it is now.
 */
export const changeClipExpiry = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  const request = parseExtendBody(await readJson(req));
  return once(
    deps,
    req,
    ["change_expiry"],
    (idempotencyKey) => carryOutExpiryChange(deps, req, ref, request, idempotencyKey),
    async (applied) => {
      const clip = await findActiveClipWithoutText(deps, req, ref.slug);
      if (!clip || clip.id !== applied.clipId) return null;
      const actions = "ttlMinutes" in request ? EXPIRY_AND_LIFETIME : EXPIRY;
      const { owner } = requireRequesterWhoCan(clip, req, ...actions);
      const files = uploadedFiles(clip).map((f) => toFile(f));
      return json({ clip: toMeta(clip, files, owner) });
    },
  );
});

async function carryOutExpiryChange(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  request: ChangeExpiryRequest,
  idempotencyKey: string | null,
) {
  // On a conflict, the rules and the new expiry are applied again to the clip as it is now.
  const extending = async (clip: ClipWithoutText, requester: Requester) => {
    const limits = deps.siteLimits();
    const expiresAt = nextExpiry(clip, request, requester, limits);
    // Every change counts, its value new or not, so an older one can't commit after it.
    const expiry_version = clip.expiry_version + 1;
    const result = await updateClipAtVersion(
      deps.db(),
      clip,
      { ...lifetimeChange(expiresAt, limits), expiry_version },
      idempotencyKey === null ? null : { key: idempotencyKey, kind: "change_expiry" },
    );
    if (result.status === "notAtVersion") return "changed";
    // The update doesn't touch files, so the rows loaded with the clip are still current.
    return toMeta(
      result.clip,
      uploadedFiles(clip).map((f) => toFile(f)),
      requester.owner,
    );
  };
  const { outcome: meta, clip } = await changeFreshClip(deps, req, ref, "extend", extending);
  announce(deps, ref.slug, clip, { event: "changed", payload: {} });
  return json({ clip: meta });
}

type ExpiryOf = Pick<
  ClipRow,
  "burn_after_read" | "encrypted" | "expires_at" | "expiry_version" | "kept_while_used"
>;

/**
 * The expiry `request` asks for, under the site's `limits`: null keeps the clip while in use. A
 * lifetime the site doesn't offer is refused, kept while in use included.
 */
function nextExpiry(
  clip: ExpiryOf,
  request: ChangeExpiryRequest,
  requester: Requester,
  limits: SiteLimits,
): string | null {
  if ("ttlMinutes" in request) {
    assertCan("changeLifetime", clip, requester);
    assertExpiryUnchanged(clip, request);
    if (!offersLifetime(limits, request.ttlMinutes)) throw refused("lifetimeNotOffered");
    return initialExpiry(request.ttlMinutes);
  }
  assertExpiryUnchanged(clip, request);
  // Its expiry slides with use: more time would last only until its next open.
  if (clip.kept_while_used) throw refused("neverExpires");
  return extendedExpiry(clip.expires_at, request.minutes, longestLifetime(limits));
}

/** Chosen over an expiry changed since (`baseExpiryVersion`): the device shows the clip now. */
function assertExpiryUnchanged(clip: ExpiryOf, request: ChangeExpiryRequest) {
  if (request.baseExpiryVersion !== clip.expiry_version) throw refused("settingChanged");
}
