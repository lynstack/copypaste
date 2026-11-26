import type { ClipPayload } from "#/shared/api";

/** Whether `c` is encrypted under the key with `salt`, or plain for null. */
export const isUnder = (c: Pick<ClipPayload, "encrypted" | "salt">, salt: string | null) =>
  c.encrypted === (salt !== null) && c.salt === salt;
