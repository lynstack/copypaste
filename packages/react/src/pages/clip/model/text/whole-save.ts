import { clipKeys, type SealedText } from "#/entities/clip";
import type { SaveClipRequest } from "#/shared/api";
import { NoClipTaken } from "./save-errors";
import type { SealedForClip } from "./text-sealing";

/** What a change to the clip that exists goes over: a version of it, and it, by `createdAt`. */
export type ClipTakenBase = { version: number; createdAt: string };

/**
 * The base of a change taken over `sent`'s version, which names the clip the doc took; throws
 * `NoClipTaken` while the doc took none (`createdAt` null), before any body names no clip.
 */
export function clipTakenBase(sent: { version: number; createdAt: string | null }): ClipTakenBase {
  if (sent.createdAt === null) throw new NoClipTaken();
  return { version: sent.version, createdAt: sent.createdAt };
}

/**
 * The body of a save of the whole text, sealed as `sealed`, to the clip that exists: saved only
 * over `base`, the version and clip the text was taken over, named `saveId`, while the clip is
 * under the key whose key id is `expectKeyId` (null: unencrypted).
 */
export function wholeSaveBody(
  sealed: Pick<SealedText, "content" | "state" | "snapshot">,
  base: ClipTakenBase,
  { saveId, expectKeyId }: { saveId: string; expectKeyId: string | null },
) {
  return {
    content: sealed.content,
    state: sealed.state,
    snapshot: sealed.snapshot,
    baseVersion: base.version,
    baseCreatedAt: base.createdAt,
    mustExist: true,
    expectKeyId,
    saveId,
  } satisfies SaveClipRequest;
}

/**
 * The body of a create of the clip holding the text sealed as `sealed`, which sets its key: the
 * slots it was made with, its write proof, whose hash the server keeps, and a new entry key pair;
 * burn-after-read on as `burnAfterRead`. The caller adds how it goes (`createOnly`, or a
 * `saveId`).
 */
export async function createBody(
  sealed: Pick<SealedForClip, "content" | "state" | "snapshot" | "encrypted" | "held">,
  { burnAfterRead }: { burnAfterRead: boolean },
): Promise<SaveClipRequest> {
  const { held } = sealed;
  const entryKey = held && (await clipKeys.newEntryKey(held));
  return {
    content: sealed.content,
    state: sealed.state,
    snapshot: sealed.snapshot,
    burnAfterRead,
    ...(held && entryKey
      ? {
          encrypted: true,
          keyId: held.keyId,
          keySlots: [...held.slots],
          keyProof: held.proof,
          entryKey,
        }
      : { encrypted: false }),
  };
}
