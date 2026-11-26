import { canDo, DENIED_CODE, type ClipAction, type RefusableAction } from "#/entities/clip";
import type * as SharedApi from "#/shared/api";
import { world, type CarriedOut } from "./fake-world";
import { fileExpired } from "../model/files/file-expiry";

/** Whether this tab may do `action` to `clip`, whose `isOwner` says whether the tab created it. */
export const tabCan = (action: ClipAction, clip: SharedApi.ClipPayload | null) =>
  canDo(action, clip, clip?.isOwner ?? false);

/**
 * The code the server names a refusal of `status` with, where the status alone tells the page what
 * happened: every 404 a clip's routes answer names its code, `notFound` for a clip gone.
 */
const CODE_OF_STATUS: Partial<Record<number, SharedApi.RefusalCode>> = { 404: "notFound" };

/** What every route of the fake server answers with, its errors built from the real ApiError. */
export function fakeServer(actual: typeof SharedApi) {
  const notFound = () => refuse("notFound");
  /** Like `clip_files_of`: a file at its expiry is gone (`isLiveFile`), whatever the clip's. */
  const current = () => {
    if (!world.clip) throw notFound();
    const clip = structuredClone(world.clip);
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
  /** Like the server's `assertCan`, by the same action table and refusals. */
  const assertCan = (action: RefusableAction) => {
    if (tabCan(action, world.clip)) return;
    const code = DENIED_CODE[action];
    throw refuse(code);
  };
  /**
   * Like the server's `once` (`packages/server/src/idempotency.ts`): a write sent again under a
   * key it was carried out under is answered by `replay`, which answers null to handle it as new;
   * a refusal is checked against the record again. A lost answer is no refusal: it goes on.
   */
  const once = async <T>(
    key: string | undefined,
    carryOut: () => Promise<T>,
    replay: (done: CarriedOut) => T | null,
  ): Promise<T> => {
    const replayed = () => {
      const done = key === undefined ? undefined : world.carriedOut.get(key);
      return done ? replay(done) : null;
    };
    const first = replayed();
    if (first) return first;
    try {
      return await carryOut();
    } catch (err) {
      if (!(err instanceof actual.ApiError) || err.mayHaveLanded) throw err;
      const raced = replayed();
      if (raced) return raced;
      throw err;
    }
  };
  /** Keeps the write sent under `key`, as the server does in the change's own transaction. */
  const carriedOut = (key: string | undefined, done: CarriedOut) => {
    if (key !== undefined) world.carriedOut.set(key, done);
  };
  return { notFound, current, refuse, failWith, assertSameClip, assertCan, once, carriedOut };
}
