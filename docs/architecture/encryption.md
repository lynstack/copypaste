# Encryption

This page is for an operator who wants to know what an encrypted clip keeps from the server, and
for a developer changing how a clip is keyed, sealed or unlocked. It says what a clip's key is,
how a passphrase or a secret link opens it, what is sealed and how, what the key's proof is and
what needs it, how the key changes, and where a device keeps keys.

Who may do what to a clip in general is in [Security](security.md#who-may-do-what). Read-only
and write-only links, and what their holders send into a clip, are in [Links](links.md).

## What the server sees

Encryption is end to end, in the browser.

- **It sees ciphertext.** Text, file names and file contents are all encrypted.
- **It sees what opens nothing by itself:**
  - the key id;
  - the slots, each a salt, a count, the wrapped root secret and a link's sealed secret;
  - each read-only link's read slot and sealed secret;
  - the entry public key, its private key wrapped by the content key, and each write-only
    link's code of it;
  - the files' wrapped keys;
  - the write proof's hash.
- **It never sees** a passphrase, a link's secret, the root secret or the proof itself.

Encryption keeps a clip's text private, and its changes too. Deleting it, saving over it or
revealing (burning) a burn-after-read one each needs [its key's proof](#the-keys-proof), which
only a device holding the key can send. The one exception is its creator's delete.

## Keys and slots

An encrypted clip's key is a random 256-bit root secret, named by a random key id (`keyId`;
`key_id` in the database). Three things derive from the root secret by HKDF-SHA-256
(`@copypaste/crypto/clip-keys`):

- its content key;
- its write proof;
- the key its links' secrets are sealed under (`linkSecretsKey`).

The root secret leaves a device only wrapped in a slot. Each way to open the clip is one slot,
and the clip's creator chooses which ones it has.

### A passphrase slot

The slot's key is derived from the passphrase by PBKDF2-SHA-256 at 600,000 iterations, under a
salt of the slot's own. The slot stores the salt with its count, so a later increase never locks
out older clips. The passphrase is shared apart from the link.

A passphrase is only as strong as it is hard to guess: anyone with the clip's name can try
passphrases against its slot offline ([Security](security.md#an-encrypted-clip-that-burns)), and
PBKDF2 slows each try without stopping a short one from being found. So wherever a person sets a
new passphrase, the page:

- **offers to generate one**: 20 random characters from an alphabet of 32 (100 bits), shown in
  the field so it can be copied (`generatePassphrase` in `@copypaste/crypto/generated-passphrase`);
- **says when a typed one is short**, at fewer than 15 characters, the length NIST SP 800-63B-4
  requires of a password used alone (`isShortPassphrase`). It still takes a short one, and never
  calls a long one strong: length is all it can know of what a person typed.

The CLI takes a short passphrase given to `--encrypt` too, and says the same of it once the clip
is made.

### A secret link slot

The slot's key is made from a random 128-bit secret by HKDF-SHA-256, under a salt of the slot's
own. The secret travels in the link's fragment after the name: `/clip#<name>.k1<secret>`. No
request carries a fragment. The page holds it in the address bar and in the tab's memory, for
Copy link, Share and the QR code.

The slot also keeps the secret sealed under `linkSecretsKey`, a key of its own that the root
secret makes. So a device that opened the clip any way can give the link again. A device holding
the content key alone (a read-only link's holder) opens none of it.

A link that can't open the clip says why, and the page opens nothing rather than ignore a part
it can't read:

| The link                                                       | What the page says                     |
| -------------------------------------------------------------- | -------------------------------------- |
| Has no secret, on a clip no passphrase opens                   | The clip opens only with its full link |
| Carries another key                                            | That key doesn't open it               |
| Has a secret cut short                                         | The link is incomplete                 |
| Carries any other part after the name (a newer version's part) | It needs a newer version               |

A read-only or write-only link whose secret is cut short says it is incomplete too
([Links](links.md#the-form-of-a-link)).

## The format

Whichever slot opens a clip, a passphrase's or a secret link's, everything from here on is the
same.

The cipher is AES-256-GCM. Everything sealed is bound, as associated data, to what it is:

| What is sealed                                                                                            | Bound to                                                                                                          |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Under the content key: the text, the doc's state or an update, a snapshot, a caret, a draft the tab keeps | What it is and the key's id                                                                                       |
| Under the content key: the entry private key                                                              | Its label, the key's id and the entry public key                                                                  |
| Under the content key: a direct transfer's invite, the file's name, size and type the channel relays      | Its label and the transfer's id (`copypaste direct invite <id>`)                                                  |
| Under the content key: the direct transfers a browser keeps listed for the clip                           | Its label and the clip's `createdAt` (`copypaste transfers <createdAt>`)                                          |
| A file's name, and its bytes                                                                              | Each to its own label, under a key of the file's own, which the clip keeps wrapped under the content key          |
| A slot                                                                                                    | The clip's name, the key's id, the slot's own id and its kind                                                     |
| A read-only link's read slot, the content key wrapped                                                     | The key's id alone: the link's holder knows no clip name nor slot id, and its key opens no other link's slot      |
| A link's sealed secret                                                                                    | The key's id, and either its slot's id (a secret link) or the link's id and kind (a read-only or write-only link) |

Every label is the UTF-8 of a JSON array (`associatedData`), except two plain strings kept
beside the code that seals them, outside `CONTENT_ITEM`: the invite's (`invite-info.ts`) and the
transfer list's (`transfer-history.ts`). A plain string never equals a JSON array, so no two labels
match. So no ciphertext the server holds or relays opens as another kind of thing, for another
clip, nor under another key, and no link's secret opens as another link's.

A file's bytes are sealed in chunks of 64 KiB. Each chunk is sealed under an IV of its own, and
bound to its place in the file and to whether it is the last. So a file is encrypted and
decrypted as a stream. A file whose chunks were moved, removed or added, or whose end was cut
off, doesn't open.

## The key's proof

The proof is a bearer secret, like the owner token: 32 bytes derived from the clip's root secret
(`writeProof`). Every request about an encrypted clip sends the proof of the key its device
holds, in the `x-clip-key-proof` header. Only a device holding the key can send it.

- **The header lists at most two proofs.** One is of the key the device holds. The other is of
  the key the device is giving the clip, while it waits on the response to that change: the
  server may carry the change out before the response arrives. The request proves the key if
  either is the clip's.
- **The server stores only the proof's SHA-256 hash.** It compares in constant time, and never
  logs the proof nor returns it.

### What needs the proof

| Action on an encrypted clip                                                                     | Needs                              |
| ----------------------------------------------------------------------------------------------- | ---------------------------------- |
| The creator extends the expiry, picks its lifetime, turns burn-after-read on or off, deletes it | The owner token alone              |
| The creator changes its key, or gives, replaces or turns off its read-only and write-only links | Both the owner token and the proof |
| Anyone holding its name reveals it, its creator included                                        | The proof                          |
| Every other action, by anyone holding its name                                                  | The proof                          |
| A read-only or write-only link's holder, what the link grants (`LINK_GRANTS`)                   | The link alone                     |

A link stands for the proof: a read-only link's holder can't make it, and a write-only link's has
no use for it, as what it sends is sealed to the clip, not under its key ([Links](links.md)).

A request refused only for want of the proof is refused `403 keyRequired`. A request the proof
would not let through either keeps its own refusal.

### A request without the proof

A `GET` that proves none of the clip's key gets the clip's locked form (`ClipLocked`, marked
`locked: true`). Its creator's `GET` gets it too. The locked form is a form of its own, not a
burn-after-read clip's seal.

| The locked form holds                  | It leaves out                        |
| -------------------------------------- | ------------------------------------ |
| The key id                             | Any ciphertext                       |
| The slots, to open the clip with       | Whether the clip burns after reading |
| Which clip it is, and at which version |                                      |

Nothing else tells such a request whether the clip burns either. Both things below are decided
as of a clip that doesn't burn (`canDoWithKey` in `@copypaste/core/access`):

- each refusal the request meets;
- the live sync it is granted. That is the clip's notice channel alone, which is the same
  whether the clip burns and hears no ciphertext (`noticeOf`, `forClip.burnAfterRead` null).

### What renews a clip kept while in use

| Request                                                                                       | Renews the clip |
| --------------------------------------------------------------------------------------------- | --------------- |
| A load proving the key                                                                        | Yes             |
| A load by a link the clip still holds, whose kind reads it (`RENEWING_LINK_KINDS`: read-only) | Yes             |
| A load proving none of the key                                                                | No              |
| A load by a write-only link                                                                   | No              |
| A live-sync grant or a file's link, by the name or by a link                                  | No              |

A link's request finds its clip by the link, never by the clip's name
(`find_and_renew_clip_by_link`).

## Changing the key

The clip's creator, proving the key, gives the clip a new key, or none (`POST /api/clip/key`).
One write carries a new root secret, its slots, every live file's key wrapped again and the
whole text sealed again. The old key and its proof open nothing of the clip after.

- **A slot kept through the change keeps its salt**, so a device holding that slot's key opens
  the new key too.
- **Adding a slot keeps the key** (`POST /api/clip/key-slots`).
- **Every encrypted clip is keyed this way.** A save sends `encrypted` only to create a clip,
  with its slots and its key's proof.

What the page offers:

- It turns encryption on with one slot, a passphrase's or a link's, and turns it off. Turning it
  on or off while the clip has files is refused.
- From the clip's encryption settings, the creator then gives the clip a passphrase and a secret
  link: one of each at most, and one at least.

| The creator                           | The key   | The secret link, if any |
| ------------------------------------- | --------- | ----------------------- |
| Adds a passphrase or a secret link    | Kept      | Kept                    |
| Changes the passphrase, or removes it | A new key | A new secret            |
| Revokes the secret link               | A new key | Gone                    |

A new key means three things:

- **What was dropped opens nothing of the clip after.**
- **Live sync moves to channels of the new key's**, so a device the change cut off hears nothing
  sent after it either ([Live sync](live-sync.md#channels)).
- **Each read-only and write-only link is replaced**, also when encryption is turned on or off
  ([Links](links.md#when-a-link-ends-or-changes)).

Changing or removing the passphrase gives the secret link a new secret because whoever learned
the old passphrase may have opened the link's secret sealed beside it. So a link shared before
stops working. The clip's settings say so first. The page says so again after, with the new link
in the address bar.

## Keys on a device

- **Keys in a tab.** A tab keeps the key of each clip it unlocked, encrypted or created, in
  memory only, until it is closed or reloaded. Coming back to the clip in the same tab asks for
  nothing. A new key of the clip asks for nothing either, when it kept the slot the clip was
  opened through.
- **Remembered keys.** A device asked to remember a clip keeps, for 7 days, the key of the slot
  it was opened through, a passphrase's or a link's. It keeps it in IndexedDB as a
  non-extractable `CryptoKey` that can only unwrap. The page can open the slot with it, but can
  never read it nor seal into the slot. The page never stores the passphrase or the link's
  secret. The remembered key opens the clip through new keys that keep that slot.
- **Forgetting keys.** Both kinds are forgotten when the clip ends, or when a load shows the key
  opens nothing: the clip is unencrypted, or under a key without its slot. A tab also forgets its
  key when the tab's key changes (another key, or encryption turned off); a remembered key
  outlives that, and is forgotten only once the tab's new key no longer opens through its slot.
  A remembered key past its 7 days is never used, and is deleted the next time the browser opens
  a clip.
- **Changes in flight.** While a tab turns encryption on, nothing it holds leaves as plaintext,
  to the server or the live-sync channel, until the server confirms. An upload names the key id
  it was encrypted with, and is refused unless that matches the clip. So a device that missed an
  encryption change can't store plaintext in an encrypted clip.

How a tab's unsaved text is kept without leaving plaintext behind is in
[Saving](saving.md#surviving-a-discarded-tab). What a weak passphrase costs a burn-after-read
clip is in [Security](security.md#burn-after-read).
