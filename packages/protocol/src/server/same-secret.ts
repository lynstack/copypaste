import { createHash, timingSafeEqual } from "node:crypto";

/** Whether two secrets are equal, compared in constant time whatever their lengths. */
export function sameSecret(a: string, b: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(a), digest(b));
}
