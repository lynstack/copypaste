# @copypaste/crypto

The encryption format of a clip: AES-GCM-256 with a key derived from the passphrase by
PBKDF2-SHA-256, or from a secret the clip's link carries by HKDF-SHA-256. Anything that reads or
writes an encrypted clip uses it. Runs anywhere with Web Crypto.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { decryptText, deriveKey, encryptText, newSalt } from "@copypaste/crypto/cipher";
import { KDF_ITERATIONS } from "@copypaste/core/limits";

const salt = newSalt();
const key = await deriveKey("passphrase", salt, KDF_ITERATIONS); // slow on purpose: once per clip
const sealed = await encryptText(key, "secret");
await decryptText(key, sealed); // "secret"

// A secret link's key: the secret travels in the link's fragment (`#name.k1<secret>`).
import { importLinkKey, newLinkSecret } from "@copypaste/crypto/link-key";

const secret = newLinkSecret(); // 128 bits, base64url
const linkKey = await importLinkKey(secret, salt); // fast: HKDF, as the secret is random
```

## Exports

| Import                       | Contents                                  |
| ---------------------------- | ----------------------------------------- |
| `@copypaste/crypto/cipher`   | Key derivation, encrypting and decrypting |
| `@copypaste/crypto/link-key` | A secret link's secret and its key        |
| `@copypaste/crypto/base64`   | Base64 and base64url encoding             |

## Notes

- The server only ever sees the salt, how the key is made (`keyKind`, and a passphrase's
  iteration count) and the ciphertext: never a passphrase nor a link's secret.
- Changing this format is a breaking change for every stored clip.

## See also

- [Security](../../docs/architecture/security.md)
