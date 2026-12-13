// What an invite says of its file: its name, size and type, which every device on the clip's
// channel hears, so an encrypted clip's key seals them, bound to the transfer they describe.

import { decryptBytes, encryptBytes } from "@copypaste/crypto/cipher";
import { DirectFileInfo } from "@copypaste/protocol/api";
import * as v from "valibot";
import { fromBase64, toBase64 } from "#/shared/lib";

/** What a sealed invite's description is bound to: its transfer, so it describes no other. */
const aadOf = (id: string) => new TextEncoder().encode(`copypaste direct invite ${id}`);

/** The invite's description of `info` for transfer `id`: sealed under `key`, the clip's, if any. */
export async function describeFile(
  id: string,
  info: DirectFileInfo,
  key: CryptoKey | null,
): Promise<{ encrypted: boolean; info: string }> {
  const json = new TextEncoder().encode(JSON.stringify(info));
  if (!key) return { encrypted: false, info: toBase64(json) };
  return { encrypted: true, info: toBase64(await encryptBytes(key, json, aadOf(id))) };
}

/**
 * The file an invite of transfer `id` describes; null when it can't be read: malformed, sealed
 * for another transfer, or sealed while this tab holds no key (`key` null) or another one.
 */
export async function describedFile(
  id: string,
  invite: { encrypted: boolean; info: string },
  key: CryptoKey | null,
): Promise<DirectFileInfo | null> {
  try {
    const bytes = fromBase64(invite.info);
    if (invite.encrypted && !key) return null;
    const json = key && invite.encrypted ? await decryptBytes(key, bytes, aadOf(id)) : bytes;
    const parsed = v.safeParse(DirectFileInfo, JSON.parse(new TextDecoder().decode(json)));
    return parsed.success ? parsed.output : null;
  } catch {
    return null;
  }
}
