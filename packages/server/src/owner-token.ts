import type { ClipRow } from "@copypaste/db/rows";
import { OWNER_TOKEN_HEADER, isOwnerToken, randomOwnerToken } from "@copypaste/protocol/api";
import { hashSecret, matchesSecretHash } from "./hashed-secret.ts";
import { HttpError } from "./http.ts";

/**
 * The creator's token, of which only the hash is stored: the one the request carries, so a create
 * retried after its response was lost still owns the clip, else a new one. Throws HttpError(400)
 * for a token not of the form `randomOwnerToken` makes.
 */
export function creatorToken(req: Request): { token: string; hash: string } {
  const sent = req.headers.get(OWNER_TOKEN_HEADER);
  if (sent !== null && !isOwnerToken(sent)) throw new HttpError(400, "Invalid owner token");
  const token = sent ?? randomOwnerToken();
  return { token, hash: hashSecret(token) };
}

/** Whether the request carries the creator's token (compared in constant time). */
export function isOwner(clip: Pick<ClipRow, "owner_token_hash">, req: Request): boolean {
  const token = req.headers.get(OWNER_TOKEN_HEADER);
  return token !== null && token !== "" && matchesSecretHash(token, clip.owner_token_hash);
}
