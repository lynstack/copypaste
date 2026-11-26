import { createHash, timingSafeEqual } from "node:crypto";
import type { ClipRow } from "@copypaste/db/rows";
import { OWNER_TOKEN_HEADER, isOwnerToken, randomOwnerToken } from "@copypaste/protocol/api";
import { HttpError } from "./http.ts";

/**
 * The creator's token, of which only the hash is stored: the one the request carries, so a create
 * retried after its answer was lost still owns the clip, else a new one. Throws HttpError(400)
 * for a token not of the form `randomOwnerToken` makes.
 */
export function creatorToken(req: Request): { token: string; hash: string } {
  const sent = req.headers.get(OWNER_TOKEN_HEADER);
  if (sent !== null && !isOwnerToken(sent)) throw new HttpError(400, "Invalid owner token");
  const token = sent ?? randomOwnerToken();
  return { token, hash: hashToken(token) };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Whether the request carries the creator's token (compared in constant time). */
export function isOwner(clip: Pick<ClipRow, "owner_token_hash">, req: Request): boolean {
  const token = req.headers.get(OWNER_TOKEN_HEADER);
  if (!token) return false;
  const a = Buffer.from(hashToken(token), "hex");
  const b = Buffer.from(clip.owner_token_hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
