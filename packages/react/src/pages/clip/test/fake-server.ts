import {
  canDoWithKey,
  clipKindOf,
  ownDeniedCode,
  deniedCode,
  tabMay,
  tabRequester,
  type ClipAction,
  type RefusableAction,
} from "#/entities/clip";
import type * as SharedApi from "#/shared/api";
import { tabKeysHere } from "./fake-crypto";
import {
  asServerHolds,
  proofFor,
  world,
  type CarriedOut,
  type CarriedOutAs,
  type CarriedOutKind,
} from "./fake-world";
import { fileExpired } from "../model/files/file-expiry";

/**
 * The write proofs a request of this tab about `slug` carries now, as its client sends them: those
 * of the keys the tab proves for the name (`TabKeys.proven`), or the test's own (`tabProof`).
 */
export function proofsSent(slug: string): readonly string[] {
  const { tabProof } = world;
  if (tabProof !== undefined) return tabProof === null ? [] : [tabProof];
  return tabKeysHere()
    .proven(slug)
    .map((key) => key.proof);
}

/**
 * The key a request proves of `clip`, as the server's `requesterOf` finds it: the clip's, when one
 * of the write proofs it carries (`sent`, by default those the tab sends now) is its; null: none.
 */
export function provenKey(clip: SharedApi.ClipPayload | null, sent?: readonly string[]) {
  if (!clip?.encrypted || clip.keyId === null) return null;
  const carried = sent ?? proofsSent(clip.slug);
  return carried.includes(proofFor(clip.keyId)) ? { keyId: clip.keyId } : null;
}

/** How a check asks who the tab is: `sent`, the proofs a request carried as it was sent. */
type Asked = { sent?: readonly string[] };

/** The key the tab proves of `clip` as `asked` asks it (`provenKey`). */
const keyAsked = (clip: SharedApi.ClipPayload | null, { sent }: Asked) => provenKey(clip, sent);

/**
 * Whether this tab may do `action` to `clip`, whose `isOwner` says whether the tab created it,
 * proving its key as `provenKey` finds.
 */
export const tabCan = (
  action: ClipAction,
  clip: SharedApi.ClipPayload | null,
  asked: Asked = {},
) => {
  const held = clip && asServerHolds(clip);
  return tabMay(action, held, keyAsked(held, asked));
};

/**
 * The code the server names a refusal of `status` with, where the status alone tells the page what
 * happened: every 404 a clip's routes respond with names its code, `notFound` for a clip gone.
 */
const CODE_OF_STATUS: Partial<Record<number, SharedApi.RefusalCode>> = { 404: "notFound" };

/** Whether the record `done` is of one of `kinds`. */
const isOfKinds = <K extends CarriedOutKind>(
  done: CarriedOut,
  kinds: readonly K[],
): done is CarriedOutAs<K> => kinds.some((kind) => kind === done.kind);

/** What every route of the fake server responds with, its errors built from the real ApiError. */
export function fakeServer(actual: typeof SharedApi) {
  const notFound = () => refuse("notFound");
  /** Like `clip_files_of`: a file at its expiry is gone (`isLiveFile`), whatever the clip's. */
  const current = () => {
    if (!world.clip) throw notFound();
    const clip = asServerHolds(structuredClone(world.clip));
    return { ...clip, files: clip.files.filter((f) => !fileExpired(f, Date.now())) };
  };
  /** The server's refusal `code`, at the status `REFUSALS` gives it. */
  const refuse = (code: SharedApi.RefusalCode, catchUp?: SharedApi.CatchUp) =>
    new actual.ApiError(actual.REFUSALS[code].status, "refused", { code, catchUp });
  /** A refusal of `status` a test asks for (`world.failSave`, …), named as the server names it. */
  const failWith = (status: number, retryAfterMs: number | null) =>
    new actual.ApiError(status, "refused", { retryAfterMs, code: CODE_OF_STATUS[status] ?? null });
  /** Like the server's `requireClip`: a change named for a clip the name no longer holds. */
  const assertSameClip = ({ createdAt }: SharedApi.ClipRef) => {
    if (!world.clip || world.clip.createdAt === createdAt) return;
    throw refuse("replaced");
  };
  /**
   * Like the server's `assertCan`, by the same action table and refusals (`deniedCode`), for the
   * requester `requesterOf` finds, as `asked` asks it.
   */
  const assertCan = (action: RefusableAction, asked: Asked = {}) => {
    const { clip } = world;
    if (tabCan(action, clip, asked)) return;
    const held = clip && asServerHolds(clip);
    const requester = tabRequester(held, keyAsked(held, asked));
    throw refuse(deniedCode(action, held && clipKindOf(held), requester));
  };
  /**
   * Like the server's `assertCanWithKey`, by the same table (`canDoWithKey`): refused with the
   * action's own code unless the tab could do it proving the key, told nothing of burning without.
   */
  const assertCanWithKey = (action: RefusableAction) => {
    const held = world.clip && asServerHolds(world.clip);
    const kind = held && clipKindOf(held);
    const requester = tabRequester(held, provenKey(held));
    if (!canDoWithKey(action, kind, requester)) throw refuse(ownDeniedCode(action, requester));
  };
  /**
   * Like the server's `onceWhenKeyed` (`packages/server/src/idempotency.ts`), for a save alone:
   * a write retried under a key it was carried out under gets the response `replay` returns, from
   * its record, which is of one of `kinds`: the writes this route records. A key kept with a write
   * of another kind names no copy of this one. `replay` returns null to have it carried out as
   * new. A refusal is checked against the record again. A lost response is no refusal: it is
   * rethrown. A text save names no key (`key` undefined): carried out as new.
   */
  const onceWhenKeyed = async <T, K extends CarriedOutKind>(
    key: string | undefined,
    kinds: readonly K[],
    carryOut: () => Promise<T>,
    replay: (done: CarriedOutAs<K>) => T | null,
  ): Promise<T> => {
    const replayed = () => {
      const done = key === undefined ? undefined : world.carriedOut.get(key);
      return done && isOfKinds(done, kinds) ? replay(done) : null;
    };
    const first = replayed();
    if (first) return first;
    try {
      return await carryOut();
    } catch (err) {
      if (!(err instanceof actual.ApiError) || err.mayHaveCommitted) throw err;
      const raced = replayed();
      if (raced) return raced;
      throw err;
    }
  };
  /**
   * Like the server's `once`: `onceWhenKeyed`, refusing a write that names no key with 400 and no
   * code, as the client receives the server's refusal.
   */
  const once = async <T, K extends CarriedOutKind>(
    key: string | undefined,
    kinds: readonly K[],
    carryOut: () => Promise<T>,
    replay: (done: CarriedOutAs<K>) => T | null,
  ): Promise<T> => {
    if (key === undefined) throw new actual.ApiError(400, "refused");
    return onceWhenKeyed(key, kinds, carryOut, replay);
  };
  /** Keeps the write sent under `key`, as the server does in the change's own transaction. */
  const carriedOut = (key: string | undefined, done: CarriedOut) => {
    if (key !== undefined) world.carriedOut.set(key, done);
  };
  return {
    notFound,
    current,
    refuse,
    failWith,
    assertSameClip,
    assertCan,
    assertCanWithKey,
    once,
    onceWhenKeyed,
    carriedOut,
  };
}
