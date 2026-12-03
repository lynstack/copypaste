import type { ClipPayload } from "#/shared/api";

/** Whether `c` is encrypted under the key with `keyId`, or unencrypted for null. */
export const isUnder = (c: Pick<ClipPayload, "encrypted" | "keyId">, keyId: string | null) =>
  c.encrypted === (keyId !== null) && c.keyId === keyId;
