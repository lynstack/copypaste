import { publicJwkOf } from "@copypaste/protocol/settings";

/**
 * The settings selfhost.yml reads that `pnpm selfhost:up` derives from `secrets`, the
 * selfhost.env it wrote: our realtime server's public key, the signing key's public half, so the
 * file (and a backup of it) holds one copy of the key.
 */
export function derivedSettings(secrets: Record<string, string>): Record<string, string> {
  const signingKey = secrets.REALTIME_SIGNING_KEY;
  if (signingKey === undefined) throw new Error("selfhost.env lacks REALTIME_SIGNING_KEY");
  return { REALTIME_PUBLIC_KEY: JSON.stringify(publicJwkOf(signingKey)) };
}
