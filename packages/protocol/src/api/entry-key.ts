import { ENTRY_PUBLIC_KEY_LENGTH, WRAPPED_KEY_LENGTH } from "@copypaste/core/limits";
import * as v from "valibot";
import { fixedBase64 } from "./clip-fields.ts";

/** An encrypted clip's entry public key (`newEntryKeyPair`): a P-256 point, base64. */
export const entryPublicKey = (key: string) => fixedBase64(key, ENTRY_PUBLIC_KEY_LENGTH);

/**
 * A clip key's entry key pair as a device gives it with the key: the public key, which what a
 * write-only link's holder sends in is sealed to, and the private key wrapped by the key's
 * content key (`wrapEntryPrivateKey`), which the server never opens.
 */
export const EntryKey = v.object(
  {
    publicKey: entryPublicKey("entryKey.publicKey"),
    wrappedPrivateKey: fixedBase64("entryKey.wrappedPrivateKey", WRAPPED_KEY_LENGTH),
  },
  "entryKey must be the key's entry key pair",
);
export type EntryKey = v.InferOutput<typeof EntryKey>;
