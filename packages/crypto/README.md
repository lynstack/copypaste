# @copypaste/crypto

The encryption format of a clip: AES-GCM-256 under a clip key's content key, made from a random
root secret that slots wrap under a key made from a passphrase (PBKDF2-SHA-256) or from a secret
the clip's link carries (HKDF-SHA-256). Anything that reads or writes an encrypted clip uses it.
Runs anywhere with Web Crypto.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

A clip key's hierarchy (`@copypaste/crypto/clip-keys`): a random root secret, named by a public
key id, makes the content key (HKDF, "copypaste content v1"), the write proof (HKDF,
"copypaste write v1") and the key its links' secrets are sealed under (`linkSecretsKey`, HKDF,
"copypaste link secrets v1"), apart from the content key, which a read-only link's holder gets.
Each way to open the clip is a slot wrapping the root secret under a key
made from a passphrase (PBKDF2) or a link's secret (HKDF, "copypaste link slot v1"), each with a
salt of its own. A file is sealed under a random file key, wrapped by the content key. Every wrap
carries associated data naming what it is for (`associatedData`): a slot its clip's name, key
id, slot id and kind, a file key its clip key's id. So none opens as another clip's, clip key's
or slot's; as those names come from the server, the reader checks they are the clip's it asked
for. What a clip's content key seals is bound the same way to its kind and the key's id
(`contentItemData`: its text, its doc's state and updates, a snapshot, a caret, a draft), and what
a file's own key seals to its kind alone (`fileItemData`: the file's name and type, its bytes), as
a file keeps its key through a new clip key. A read-only or write-only link's secret also makes
the token sent in place of the clip's name (`linkAuthToken`, HKDF, "copypaste link auth v1"),
which opens nothing. A read-only link's secret makes its read slot's key too (`readSlotKeys`,
HKDF, "copypaste read slot v1"), which wraps the content key's bytes (`contentKeyBits`,
`wrapContentKey`), bound to the clip key's id alone: its holder reads the clip but never holds the
root secret, so never makes the write proof. Every link's secret, a secret link's slot's and a
read-only or write-only link's alike, is kept sealed under the links' secrets key
(`sealLinkSecret`), bound to the clip key and to that one slot or link by its id, so every device
holding the root secret can give it again, no server can hand one link's secret out as another's,
and the content key opens none of them.

What a write-only link's holder sends into an encrypted clip, an entry, is sealed to the clip's
entry key pair (`@copypaste/crypto/entry-keys`): a P-256 pair made new with each clip key. The
sender makes a one-time pair, and the secret the two share (ECDH), then a key its write-only link's
secret makes (HKDF, "copypaste entry sender v1"), give the entry's AES-256-GCM key (HKDF,
"copypaste entry v1", under both public keys), bound to the clip key's id; the sender keeps nothing
that opens it again, and it opens only with that link's secret (`openEntry`), so never as one the
server, which holds the public key, sealed itself. The clip keeps the private key wrapped by its
content key, bound to the clip key's id and to the public key (`wrapEntryPrivateKey`): whoever
reads the clip opens its entries, and unwrapping it proves the public key beside it is the clip's
own. A write-only link's secret makes a code of the public key (`entryKeyMac`, HMAC-SHA-256 under
HKDF, "copypaste entry key mac v1"), which the clip keeps with the link: its holder seals only to a
key that code fits (`isEntryKeyOfLink`), never to one a server handed it in its place.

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

| Import                         | Contents                                                                   |
| ------------------------------ | -------------------------------------------------------------------------- |
| `@copypaste/crypto/cipher`     | Encrypting and decrypting under a key, a new salt                          |
| `@copypaste/crypto/clip-keys`  | A clip key's root secret, its slots, content key, write proof, file keys   |
| `@copypaste/crypto/entry-keys` | A clip's entry key pair, sealing and opening an entry, a link's code of it |
| `@copypaste/crypto/link-key`   | A new secret link's secret                                                 |
| `@copypaste/crypto/base64`     | Base64 and base64url encoding                                              |

## Notes

- The server only ever sees the clip key's id, its slots (each a salt, a passphrase's iteration
  count, the wrapped root secret, a link slot's sealed secret), the write proof a change sends
  (it keeps its hash) and ciphertext: never a passphrase, a link's secret nor the root secret.
- Changing this format is a breaking change for every stored clip.

## See also

- [Security](../../docs/architecture/security.md)
