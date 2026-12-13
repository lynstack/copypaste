# @copypaste/crypto

The encryption format of a clip: AES-GCM-256 under a clip key's content key, made from a random
root secret that slots wrap under a key made from a passphrase (PBKDF2-SHA-256) or from a secret
the clip's link carries (HKDF-SHA-256). Anything that reads or writes an encrypted clip uses it.
Runs anywhere with Web Crypto.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

[Encryption](../../docs/architecture/encryption.md) explains the model and what the server sees,
and [Links](../../docs/architecture/links.md) read-only and write-only links and entries. This
page lists what a caller of the package needs: the keys, the exports and an example.

### The keys

```text
root secret (random; named by a public key id)
├─ wrapped by each slot's key
│  ├─ a passphrase slot's: PBKDF2 of the passphrase
│  └─ a link slot's: HKDF of a secret link's secret
├─ HKDF ─▶ content key
│  ├─ seals the text, doc, snapshot, caret, draft
│  ├─ wraps each file's key (random), which seals the file's name, type and bytes
│  ├─ wraps the entry private key
│  └─ wrapped by a read-only link's read slot key (HKDF of the link's secret)
├─ HKDF ─▶ write proof
└─ HKDF ─▶ link-secrets key
   └─ seals each link's secret
```

Every HKDF is HKDF-SHA-256 giving 256 bits; every seal and wrap is AES-256-GCM with associated
data naming what it is for (`associatedData`), listed under "Bound to".

| Key                                        | Derived from                                                                                                            | HKDF info                    | What it protects                                                                                                         | Bound to                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Root secret (`newRootSecret`)              | Random, 32 bytes; named by a public key id (`newKeyId`)                                                                 | None                         | Makes the content key, the write proof and the link-secrets key                                                          | Nothing: it leaves the device only wrapped in a slot                                                                |
| Passphrase slot key (`passphraseSlotKeys`) | The passphrase, by PBKDF2-SHA-256 under the slot's salt and iteration count                                             | None (PBKDF2)                | Wraps the root secret (`wrapRootSecret`)                                                                                 | The clip's name, the key id, the slot's id and its kind (`SlotLabel`)                                               |
| Link slot key (`linkSlotKeys`)             | A secret link's secret, under the slot's salt                                                                           | `copypaste link slot v1`     | Wraps the root secret (`wrapRootSecret`)                                                                                 | The clip's name, the key id, the slot's id and its kind (`SlotLabel`)                                               |
| Content key (`contentKey`)                 | The root secret                                                                                                         | `copypaste content v1`       | Seals the text, the doc's state and updates, a snapshot, a caret, a draft; wraps each file key and the entry private key | An item: its kind and the key id (`contentItemData`). A file key: the key id                                        |
| Write proof (`writeProof`)                 | The root secret                                                                                                         | `copypaste write v1`         | Nothing: sent with each change, and the server keeps its hash                                                            | Not a key: it seals nothing                                                                                         |
| Link-secrets key (`linkSecretsKey`)        | The root secret                                                                                                         | `copypaste link secrets v1`  | Seals every link's secret (`sealLinkSecret`): a secret link's slot's, a read-only link's and a write-only link's         | The key id, and the slot's id (a secret link) or the link's id and kind (`LinkSecretLabel`)                         |
| File key (`newFileKey`)                    | Random, 32 bytes, one a file                                                                                            | None                         | Seals the file's name and type, and its bytes in chunks (`@copypaste/crypto/file-cipher`)                                | Name and type: their label alone (`fileMetaData`). A chunk: its place, and whether it is the last (`fileChunkData`) |
| Read slot key (`readSlotKeys`)             | A read-only link's secret, with no salt                                                                                 | `copypaste read slot v1`     | Wraps the content key's bytes (`contentKeyBits`, `wrapContentKey`)                                                       | The key id alone                                                                                                    |
| Link token (`linkAuthToken`)               | A read-only or write-only link's secret                                                                                 | `copypaste link auth v1`     | Nothing: sent in place of the clip's name                                                                                | Not a key: it seals nothing                                                                                         |
| Entry key pair (`newEntryKeyPair`)         | Random, P-256, made new with each clip key                                                                              | None                         | Entries are sealed to its public key; the clip keeps its private key wrapped by the content key (`wrapEntryPrivateKey`)  | The wrapped private key: the key id and the public key                                                              |
| Entry sender key (inside `sealEntry`)      | A write-only link's secret                                                                                              | `copypaste entry sender v1`  | Goes into each entry's key, so an entry opens only with that link's secret                                               | Not a cipher key: it seals nothing                                                                                  |
| An entry's key (`sealEntry`, `openEntry`)  | The ECDH secret of the sender's one-time pair and the entry key pair, then the entry sender key, under both public keys | `copypaste entry v1`         | Seals one entry's text                                                                                                   | The key id                                                                                                          |
| Entry key MAC key (`entryKeyMac`)          | A write-only link's secret                                                                                              | `copypaste entry key mac v1` | Makes a code (HMAC-SHA-256) of the entry public key, which the clip keeps with the link                                  | The key id and the public key                                                                                       |

### What the format guarantees

- **No wrap opens as another clip's, clip key's or slot's.** The names in a wrap's associated
  data come from the server, so the reader checks they are the clip's it asked for.
- **Nothing the content key seals opens as another kind of item, nor under another clip key.**
- **A file keeps its key through a new clip key**, which is why its name and type are bound to
  their kind alone.
- **A file of any size is sealed and opened as a stream** (`fileSealer`, `fileOpener`). No chunk
  opens in another's place, and a file cut short, or with chunks added, doesn't open.
- **A read-only link's holder reads the clip but never holds the root secret**, so never makes
  the write proof: its read slot wraps the content key alone.
- **A link's token opens nothing.**
- **Every device holding the root secret can give a link again**, as its secret is kept sealed
  under the link-secrets key. No server can hand one link's secret out as another's, and the
  content key opens none of them.
- **A write-only link's holder keeps nothing that opens an entry it sent.**
- **An entry opens only with its sender's link's secret** (`openEntry`), so never as one the
  server, which holds the public key, sealed itself.
- **Whoever reads the clip opens its entries.** Unwrapping the entry private key proves the
  public key beside it is the clip's own.
- **A write-only link's holder seals only to a key its link's code fits** (`isEntryKeyOfLink`),
  never to one a server handed it in its place.

### Example

```ts
import { decryptText, encryptText, newSalt } from "@copypaste/crypto/cipher";
import { contentItemData, contentKey, newKeyId, newRootSecret } from "@copypaste/crypto/clip-keys";
import { linkSlotKeys, passphraseSlotKeys, wrapRootSecret } from "@copypaste/crypto/clip-keys";
import { writeProof } from "@copypaste/crypto/clip-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import { KDF_ITERATIONS } from "@copypaste/core/limits";

const root = newRootSecret(); // kept in the tab's memory, never sent
const keyId = newKeyId();
const slot = await passphraseSlotKeys("passphrase", newSalt(), KDF_ITERATIONS); // slow on purpose
const label = { slug: "notes", keyId, slotId: "s1", kind: "passphrase" } as const;
const wrapped = await wrapRootSecret(slot.wrap, root, label);
const content = await contentKey(root); // seals the text, updates and file keys
const proof = await writeProof(root); // sent with each change; the server keeps its hash
const sealed = await encryptText(content, "secret", contentItemData("text", keyId));
await decryptText(content, sealed, contentItemData("text", keyId)); // "secret"

// A secret link's secret travels in the link's fragment (`#name.k1<secret>`).
const secret = newLinkSecret(); // 128 bits, base64url
const linkSlot = await linkSlotKeys(secret, newSalt()); // fast: HKDF, as the secret is random
```

## Exports

| Import                                   | Contents                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| `@copypaste/crypto/cipher`               | Encrypting and decrypting under a key, a new salt                          |
| `@copypaste/crypto/clip-keys`            | A clip key's root secret, its slots, content key, write proof, file keys   |
| `@copypaste/crypto/file-cipher`          | A file's bytes sealed and opened as a stream, chunk by chunk               |
| `@copypaste/crypto/entry-keys`           | A clip's entry key pair, sealing and opening an entry, a link's code of it |
| `@copypaste/crypto/link-key`             | A new secret link's secret                                                 |
| `@copypaste/crypto/direct-handshake`     | A direct transfer's commitment, the code both ends compare, sealed boxes   |
| `@copypaste/crypto/generated-passphrase` | A random passphrase to offer in place of a typed one                       |
| `@copypaste/crypto/base64`               | Base64 and base64url encoding                                              |

## Notes

- The server only ever sees the clip key's id, its slots (each a salt, a passphrase's iteration
  count, the wrapped root secret, a link slot's sealed secret), the write proof a change sends
  (it keeps its hash) and ciphertext: never a passphrase, a link's secret nor the root secret.
- Changing this format is a breaking change for every stored clip.
- `src/format-vectors.test.ts` holds a known answer of every stored form: a value sealed once
  under fixed inputs, which the code must still open. A change that fails it changes the format;
  a reader written in another language checks itself against the same values.

## See also

- [Direct transfer](../../docs/architecture/direct-transfer.md)
- [Encryption](../../docs/architecture/encryption.md)
- [Links](../../docs/architecture/links.md)
- [Security](../../docs/architecture/security.md)
