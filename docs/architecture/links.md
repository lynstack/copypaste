# Read-only and write-only links

This page is for an operator who wants to know what a person handed such a link can do, and for
a developer changing the links, their routes or the entries a write-only link sends. It says
what each kind of link grants and withholds, when a link stops working, and what keeps a server
from misusing one on an encrypted clip.

A clip's creator gives, replaces and turns off its links, on a clip that doesn't burn after
reading ([Security](security.md#who-may-do-what)). A secret link is another thing: it names the
clip and carries its key ([Encryption](encryption.md#a-secret-link-slot)).

## What a link is

A read-only or write-only link is a grant of its own. It is bound to the clip, never to the
clip's name.

- **The holder sends a token the link's secret makes** (`linkAuthToken`). The clip keeps only
  the token's SHA-256 hash, like the owner token's.
- **Each kind grants only its own actions**, on a clip encrypted or not (`LINK_GRANTS` in
  `@copypaste/core/access`). Neither kind is the creator.
- **A holder reaches the clip only through routes of its own.** They name the clip by the
  link's header (`x-clip-link`), never by its name.
- **Three failures get the same `404 linkGone`:** a token no link has, a link turned off, and a
  link of a clip that ended.

| Kind       | Grants                            | Its routes                                                   |
| ---------- | --------------------------------- | ------------------------------------------------------------ |
| Read-only  | Read the clip, and follow it live | `/api/clip/by-link`, its realtime grant and its files' links |
| Write-only | Send into the clip                | `/api/clip/by-link/inbox` and `/api/clip/by-link/entries`    |

### The form of a link

A link carries no clip name: `/clip#.r1<secret>` for a read-only link, `/clip#.w1<secret>` for a
write-only one. A link whose secret is cut short says it is incomplete.

A link says whether its clip is encrypted. An encrypted clip's link ends in `.e1`
(`#.r1<secret>.e1`, `#.w1<secret>.e1`), written by the device that gave it. The holder takes no
server's word against it (`linkFitsEncryption`):

- a reader shows nothing of a clip handed over as unencrypted;
- a sender sends nothing as written;
- a link without the part refuses an encrypted clip the same way.

So a server can neither pass text of its own off as an encrypted clip's, nor be sent in
plaintext what was meant to be sealed.

### When a link ends or changes

- **A clip's links go with it.**
- **They are dropped once the clip turns burn-after-read** (`clips_drop_links`).
- **Every change of the clip's key replaces each link, in the same write.** Turning encryption
  on or off is such a change. The new link's secret, and a read-only link's read slot, are under
  the new key. So no link shared before opens the clip after, and a link's `.e1` part and its
  clip never part ways. The clip's settings say so first.

## A read-only link

Its holder is the clip's reader.

**The reader can:**

- read the clip's text and files;
- follow the clip live.

**The reader cannot:**

- write anything: the server refuses it every write;
- learn the clip's name, its creator, its settings or its key's slots. What it reads
  (`LinkedClip`) holds none of them. A passphrase's holder could be guessed offline from the
  slots;
- appear on the clip's channel: its live-sync token watches the channel without its presence
  (`clip_watch_topic`, [Live sync](live-sync.md)).

A load by a read-only link is a use of the clip, which renews one kept while in use
([Encryption](encryption.md#what-renews-a-clip-kept-while-in-use)).

### Its read slot, on an encrypted clip

A read-only link of an encrypted clip carries a random 128-bit secret in its fragment
(`/clip#.r1<secret>.e1`). HKDF-SHA-256 makes two things from it: the token the holder sends in
place of the name, and the key of the link's read slot.

- **The read slot wraps the content key alone, never the root secret.** Its holder opens the
  clip's text, its updates and its files' keys. It never makes the write proof, so the server
  refuses it every write, as it does anyone proving no key.
- **The slot is bound to the key's id, not the clip's name**, which its holder never learns.
- **The clip keeps the link's secret sealed under the links' secrets key**, as it keeps a secret
  link's. So a device that opened the clip any way can give the link again.

### Turning it off

Nothing revokes a live-sync token, so the clip's read-only links name its channels. Turning a
link off or replacing it moves every device to new channels. The old link's token then admits
its holder only to channels the devices leave as soon as they hear of the change, a moment later
([Live sync](live-sync.md#channels)).

On an encrypted clip, this ends the holder's access through the server at once. A holder who
kept the content key could still read ciphertext it got some other way (a leak of the database),
until the clip gets a new key. Changing or removing the clip's passphrase gives it one
([Encryption](encryption.md#changing-the-key)).

## A write-only link

A write-only link (`/clip#.w1<secret>`) opens a page that shows nothing of the clip: a field to
send text by, and what that tab sent, kept in its memory alone.

**The holder can:**

- send text into the clip, as entries.

**The holder cannot:**

- read anything of the clip: never its name, text, files, settings, version or expiry;
- join a channel;
- keep the clip alive: sending renews nothing;
- read back what it sent into an encrypted clip.

**What the holder is told** (`ClipInbox`) is only how to seal what it sends, and that an entry
was taken. How to seal is, for an encrypted clip, its key id, its entry public key and the
link's code of that key.

**How the page sends.** As it opens, and before each send, the page asks the site how to seal
for the clip. On an encrypted clip it seals only to an entry public key that its link's own code
fits. Otherwise it sends nothing and says the link can't be used.

**Text typed and not sent** is the tab's. For an encrypted clip it never goes to storage
([Saving](saving.md#surviving-a-discarded-tab)).

## Entries

What a write-only link's holder sends waits apart from the clip's text (`clip_entries`), until a
device that may edit the clip merges or drops it. The devices holding the clip's name merge what
was sent into its text, each entry a paragraph. An entry that doesn't fit is kept waiting, to
copy or drop.

Entries count against the clip:

| Limit                 | Value |
| --------------------- | ----- |
| Entries waiting       | 100   |
| Their size together   | 1 MB  |
| One entry, as written | 64 KB |

An unencrypted clip's entries are taken as written: the server holds its text already. The rest
of this section is about an encrypted clip.

### The entry key pair

Every clip key comes with a P-256 key pair of its own, made new with it
(`@copypaste/crypto/entry-keys`).

- **The public key** is what an entry is sealed to. So neither the server nor the holder itself
  reads the entry back.
- **The private key** opens entries. The clip keeps it wrapped by its content key, bound to the
  public key beside it.

The server hands the public key out, so a holder can't take it on trust. Each write-only link
keeps a code of the public key that the link's own secret makes (HMAC-SHA-256), and its holder
seals only to a key that code fits.

The device giving the link makes that code only of a public key it can vouch for: one it made
itself, or one whose private key it unwrapped beside it under the clip's key. It never makes
the code of a key that a response named alone. So a server can't have a link coded for a key of
its own.

### An entry opens only as one a link's holder sent

The entry public key seals for anyone who has it, the server among them. So an entry's key is
made of two secrets:

- the secret that the sender's one-time key and the clip's entry key share (ECDH);
- a key the write-only link's own secret makes (HKDF-SHA-256).

The second is a pre-shared key beside the exchange, the way HPKE's PSK mode (RFC 9180)
authenticates a sender.

A device merging entries works in three steps:

1. It reads the clip's links with the entries (`GET /api/clip/entries`).
2. It opens the secret of each write-only link kept under the clip's key. It never uses a
   secret listed as written, which a server could have chosen.
3. It opens each entry with each secret in turn. An entry that opens with none merges nothing
   and is dropped.

So a server can't write text of its own into an encrypted clip as an entry.

### Entries of a link turned off or replaced

What the link's holder sent, and no device opened before the link was turned off or replaced,
is dropped with it. A page that already opened an entry keeps its text while it waits to be
copied or dropped, until the page is closed. The page says so before such a link is turned off
or replaced while entries wait.

## What a server can still do

Turning a link off is the server's to carry out, and it keeps what the clip stores.

- **Until the clip gets a new key, it can still list a write-only link it was told to turn
  off.** It keeps the link's sealed secret, so a server working with the link's former holder
  could still list the link.
- **Until then, it can send a holder's own entry again.**
- **It can reorder entries, or withhold one**, as it can any ciphertext it keeps.

A read-only link's former holder is limited the same way: only a new key ends what it could
read with a content key it kept ([Turning it off](#turning-it-off)).
