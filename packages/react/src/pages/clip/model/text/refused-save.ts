import * as Y from "yjs";
import { openBytes } from "#/entities/clip";
import { ApiError, type CatchUp } from "#/shared/api";
import type { TextToSave } from "./clip-text.types";
import { refusedForItsKey } from "./save-errors";
import type { ClipState } from "../session/clip-state";

/**
 * Rounds one save makes before a stale refusal stands: each new round counts, after a merge, a
 * fold or the tab's new key alike.
 */
export const MAX_MERGE_ATTEMPTS = 3;

/** The key a save was sealed under, and its key id. */
export type SealedWith = { key: CryptoKey | null; keyId: string | null };

/** The key this tab saves under, and its key id, as a refused save's refetch must leave them. */
export function encryptionOf(state: ClipState): SealedWith {
  const { key, keyId } = state;
  return { key, keyId };
}

/** Whether `a` and `b` are the same key under the same key id. */
export const sameEncryption = (a: SealedWith, b: SealedWith) =>
  a.key === b.key && a.keyId === b.keyId;

/**
 * Whether `err` refused a save sealed under `from`, a key this tab no longer saves under, or will
 * not once this session takes the key the tab gave the clip.
 */
export function refusedUnderReplacedKey(state: ClipState, err: unknown, from: SealedWith) {
  const replaced = !sameEncryption(state, from);
  const replacing = state.encryption.keptBack(from.key, from.keyId) === "pending";
  return refusedForItsKey(err) && (replaced || replacing);
}

/**
 * Whether the refetch after a stale refusal left the clip writable as `from` (the encryption
 * the save was sealed under) and took a version past `refused`, or another clip made under the
 * name: so the text merged, or was offered to copy, and what is left can be saved again.
 * Otherwise (offline, sealed, ended, locked or re-keyed) the refusal stands.
 */
function mergedAfterRefusal(
  state: ClipState,
  from: SealedWith,
  refused: Pick<TextToSave, "version" | "createdAt">,
) {
  const { doc } = state;
  const moved = doc.version !== refused.version || doc.createdAt !== refused.createdAt;
  return state.textWritable && sameEncryption(state, from) && moved;
}

/**
 * Takes `err`, which refused on round `attempt` a save of `sent` sealed under `from`: rethrows it
 * unless it is a stale refusal with rounds left (`MAX_MERGE_ATTEMPTS`). Else merges what the
 * refusal brought when it applies (`mergeCatchUp`), or what `reload` (a load holding the
 * session's queue) brings. Resolves whether what is left may be saved again (`mergedAfterRefusal`);
 * throws the load's refusal when the site has no room to send the clip (`OUT_OF_ROOM`).
 */
export async function mergeAfterStale(
  state: ClipState,
  reload: () => Promise<Error | null>,
  err: unknown,
  { attempt, from, sent }: StaleRound,
): Promise<boolean> {
  const stale = err instanceof ApiError && err.code === "stale";
  if (!stale || attempt >= MAX_MERGE_ATTEMPTS) throw err;
  if (err.catchUp && (await mergeCatchUp(state, err.catchUp, from, sent))) return true;
  const failure = await reload();
  if (mergedAfterRefusal(state, from, sent)) return true;
  // What there is to merge is refused for the day: said, and held, rather than asked for again.
  if (failure instanceof ApiError && failure.outOfRoom) throw failure;
  return false;
}

/** A round of a save refused as stale, for `mergeAfterStale`. */
type StaleRound = {
  /** The round's number, from 1. */
  attempt: number;
  from: SealedWith;
  sent: Pick<TextToSave, "version" | "createdAt" | "generation">;
};

/**
 * Merges `catchUp`, what the server's response to a save refused as behind held, sealed under the
 * key `from` the save was sealed under, when it applies (`catchUpApplies`) and opens: its updates
 * merge then even when the doc lacks some of the state. Resolves whether the doc then holds all
 * the server does, recorded as the server's (`ClipText.catchUp`), so what is left can be saved
 * again; false when it can't tell (another key since, another clip, a doc replaced, bytes that
 * don't open, or a state the doc never got): the clip loads.
 */
async function mergeCatchUp(
  state: ClipState,
  catchUp: CatchUp,
  from: SealedWith,
  refused: Pick<TextToSave, "createdAt" | "generation">,
) {
  const { key, keyId } = from;
  const under = key && keyId !== null ? { key, keyId } : null;
  const opened = await Promise.all([
    openBytes(under, "snapshot", catchUp.snapshot).then((bytes) => Y.decodeSnapshotV2(bytes)),
    Promise.all(catchUp.updates.map((u) => openBytes(under, "doc", u))),
  ]).catch(() => null);
  const { doc } = state;
  const now = {
    key: state.key,
    keyId: state.keyId,
    writable: state.textWritable,
    generation: doc.generation,
    createdAt: doc.createdAt,
  };
  const asSent = catchUpApplies(now, from, refused, catchUp);
  if (!opened || !asSent) return false;
  const [snapshot, updates] = opened;
  return doc.catchUp(snapshot, updates, catchUp);
}

/** The text as a refused save's catch-up finds it: its key, the doc and the clip it is of. */
type TextNow = SealedWith & {
  /** `ClipState.textWritable`. */
  writable: boolean;
  generation: number;
  createdAt: string | null;
};

/**
 * Whether `catchUp`, the response to a save taken as `refused` and sealed under `from`, applies to
 * the text as it is `now`: under the same key, still writable, in the same doc, of the clip both
 * the save and the catch-up are of. Otherwise the clip loads.
 */
export function catchUpApplies(
  now: TextNow,
  from: SealedWith,
  refused: Pick<TextToSave, "createdAt" | "generation">,
  catchUp: Pick<CatchUp, "createdAt">,
): boolean {
  return (
    sameEncryption(now, from) &&
    now.writable &&
    now.generation === refused.generation &&
    now.createdAt === refused.createdAt &&
    catchUp.createdAt === refused.createdAt
  );
}
