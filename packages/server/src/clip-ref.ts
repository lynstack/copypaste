import type { WholeClip, ClipWithoutText } from "@copypaste/db/rows";
import type { ClipRef } from "@copypaste/protocol/api";
import { findAndRenewActiveClip, requireActiveClipWithoutText } from "./active-clip.ts";
import { refused } from "./http.ts";
import type { ServerDeps } from "./server-deps.ts";

/** Refused as "notFound" without a clip, or "replaced" when the name holds another than `ref`. */
function named<C extends { created_at: string }>(ref: ClipRef, clip: C | null): C {
  if (!clip) throw refused("notFound");
  if (clip.created_at !== ref.createdAt) throw refused("replaced");
  return clip;
}

/**
 * Deletes the clip under the name if it expired; otherwise returns the clip `ref` names, without
 * its text (`requireActiveClipWithoutText`). Never renews it.
 */
export async function requireClip(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
): Promise<ClipWithoutText> {
  return named(ref, await requireActiveClipWithoutText(deps, req, ref.slug));
}

/**
 * Deletes the clip under the name if it expired; otherwise renews the clip `ref` names, for a
 * request proving its key if it has one (`proofHashes`), and returns it whole, text included
 * (`findAndRenewActiveClip`).
 */
export async function requireAndRenewWholeClip(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  proofHashes: readonly string[],
): Promise<WholeClip> {
  return named(ref, await findAndRenewActiveClip(deps, req, ref.slug, { proofHashes }));
}
