# Security

To report a vulnerability, see [SECURITY.md](../../SECURITY.md).

## The model

**The clip name is the secret.** Whoever has a clip's URL may read and edit it, so the name must
never leak:

- it is never in a page's path in the links the app makes: a clip's link is `/clip#<name>`
  (`clipLinkPath`), the name in the fragment, which no request carries, so every clip page loads
  as `/clip`, below the site's base path if it has one;
- it is never in an API request's path: a request names its clip in the `x-clip-name` header
  (`CLIP_NAME_HEADER`), so an access log in front of the app keeps only `/api/clip` and its
  subroutes;
- it is never logged: log lines name routes by template (`/api/clip/files/[fileId]`);
- it is never sent in a `Referer` (`Referrer-Policy: no-referrer`);
- it never reaches a tracker or an error report the host adds: a page's URL reaches one
  without its hash, and a path the app has no page at as `/not-found` (`reportedUrl`);
- it is never rendered on the server: the clip page is one static shell, and the browser loads
  the clip from the API;
- browser storage names a clip only by a hash of it (`clipStorageKey`).

A clip opens only at its link: a path such as `/<name>` is no page (it responds 404), so a site's
pages never take a clip's name in their path, and no name is reserved. A name typed there still
reaches the request log of a host or proxy in front of the app (Vercel's, an operator's nginx),
as any URL typed does, though never a tracker or an error report; the self-hosted stack's Caddy
leaves paths out of its log.

Short custom names can be guessed. The app warns about them and suggests a secret link, and the
host's rate limit slows guessing; the self-hosted stack has none until its operator adds one. A
clip that must stay private whatever its name is a secret link's ([Encryption](#encryption)): its
link carries a key the name alone doesn't.

## Data access

- The browser never reaches the database. Every read and write goes through the API, which runs
  as `service_role`. Row-level security is on with no policies, the public `anon` and
  `authenticated` roles hold no privilege on any table, and the SQL functions are revoked from
  them. A live-sync token's role, `copypaste_live_sync`, may only read and send on its clip's
  channels.
- The browser reaches the object store only through short-lived links the server signs: an
  upload link the store refuses for any size but the declared one, and download links served as
  attachments, never rendered. Previews render only raster images, PDFs and text.
- The browser joins only the live-sync channel of the clip it shows, with a token granted for
  that clip ([Live sync](live-sync.md#channels)).

## Who may do what

One table decides it: `canDo` in `@copypaste/core`. The API's routes refuse through `assertCan`,
built on it, for the requester `requesterOf` makes of the request, and never check ownership or
the key's proof inline.

| Action                                                       | The creator                              | Anyone else with the URL                 |
| ------------------------------------------------------------ | ---------------------------------------- | ---------------------------------------- |
| Read, edit, extend the expiry, delete, attach files, sync    | Yes                                      | Yes, unless the clip burns after reading |
| Turn burn-after-read or encryption on or off                 | Yes                                      | No                                       |
| Pick the clip's lifetime, or keep it while in use            | Yes                                      | No                                       |
| Give, replace or turn off its read-only and write-only links | Yes, unless the clip burns after reading | No                                       |

Before a burn-after-read clip is revealed, anyone else gets it sealed and may only reveal it.

A read-only or write-only link is a grant of its own, bound to the clip, never to its name: its
holder sends the token the link's secret makes (`linkAuthToken`), of which the clip keeps only the
SHA-256 hash, like the owner token. A read-only link may read the clip and follow it live; a
write-only link may send into it; neither does anything else, on a clip encrypted or not, and
neither is the creator (`LINK_GRANTS` in `@copypaste/core/access`). A clip's links go with it, and
once it turns burn-after-read (`clips_drop_links`). A change of its key gives each a new one in
the same write, its secret and read slot under the new key, so no link shared before opens the
clip after, and the panel says so first. A link's holder reaches the clip
only through routes of its own (`/api/clip/by-link`, its realtime grant and its files' links for a
read-only link; `/api/clip/by-link/inbox` and `/api/clip/by-link/entries` for a write-only one), which
name the clip by the link's header (`x-clip-link`), never by its name, and answer a token no link
has, a link turned off and one of a clip that ended the same `404 linkGone`. Nothing revokes a
live-sync token, so the clip's read-only links name its channels: turning one off or replacing it
moves every device to new ones, and the old link's token admits its holder only to channels the
devices leave as soon as they hear of it, a moment later ([Live sync](live-sync.md#channels)).
A write-only link's holder is told only how to seal what it sends (`ClipInbox`: an encrypted
clip's key id, its entry public key and the link's code of it) and that an entry was taken: never
the clip's name, text, files, settings, version or expiry, and it joins no channel. What it sends
waits apart from the text (`clip_entries`), counted against the clip (100 entries, 1 MB
together, 64 KB each as written), until a device that may edit the clip merges or drops it;
sending renews nothing, so a holder can't keep a clip alive.
What a read-only link's holder reads (`LinkedClip`) holds neither the clip's name, nor its creator,
its settings or its key's slots, which a passphrase's holder could be guessed from offline; its
live-sync token watches the clip's channel without its presence (`clip_watch_topic`,
[Live sync](live-sync.md)).

An encrypted clip ([Encryption](#encryption)) asks for more: every action needs its key's
proof as well, but the creator's extending the expiry, picking its lifetime, turning
burn-after-read on or off, and deleting it, which need the owner token alone. Revealing it needs
the proof too, from anyone. A request the proof would let through is refused `403 keyRequired`;
any other keeps its own refusal. Changing its key needs both the owner token and the proof. A
`GET` proving none of its key, its creator's too, gets the clip's locked form
(`ClipLocked`, marked `locked: true`, apart from a burn-after-read clip's seal): its key id,
its slots, which clip it is and at which version, but no ciphertext, and not whether it burns
after reading. Nothing else tells such a request that either: each refusal it meets and the
live sync it is granted (the clip's notice channel alone, the same whether it burns, which hears
no ciphertext: `noticeOf`, `forClip.burnAfterRead` null) are decided as of
a clip that doesn't burn (`canDoWithKey` in `@copypaste/core/access`). Only a load proving the key,
or a load by a link the clip still holds whose kind reads it (`RENEWING_LINK_KINDS`: a
read-only link's, never a write-only link's), renews a clip kept while in use; a live-sync grant
or a file's link renews nothing, by the name or by a link. A link's request finds its clip by the
link, never by the clip's name (`find_and_renew_clip_by_link`).

**The key's proof** is a bearer secret, as the owner token is: 32 bytes derived from the clip's
root secret (`writeProof`), sent in the `x-clip-key-proof` header. The header lists at most two:
the key the device holds, and the one a change of its gives the clip while it waits on the
response, which the server may carry out before the response arrives. The request proves the key if
either is the clip's. The server stores only the proof's SHA-256 hash, compares in constant time,
and never logs it nor returns it.

**The creator** is the browser holding the clip's owner token. The creating browser makes the
token and sends it with the create, so a retried create still owns the clip; the server stores
only its hash and compares in constant time.

A grant that outlives its request (a file link, a live-sync token) is bound to the clip it was
granted for, by its creation time, never to the name alone: a clip deleted and made again under
the same name is another clip.

## Encryption

Encryption is end to end, in the browser. An encrypted clip's key is a random 256-bit root
secret, named by a random key id (`keyId`; `key_id` in the database), from which its content key,
its write proof and the key its links' secrets are sealed under (`linkSecretsKey`) derive by
HKDF-SHA-256 (`@copypaste/crypto/clip-keys`). The root secret never
leaves a device but wrapped in a slot: each way to open the clip is one, its creator's choice.

- **A passphrase's slot.** Its key is derived from the passphrase by PBKDF2-SHA-256 at 600,000
  iterations, under a salt of its own, which the slot stores with its count, so a later increase
  never locks out older clips. The passphrase is shared apart from the link.
- **A secret link's slot.** Its key is made from a random 128-bit secret by HKDF-SHA-256, under a
  salt of its own, and the secret travels in the link's fragment after the name:
  `/clip#<name>.k1<secret>`. No request carries a fragment; the page holds it in the address bar
  and in the tab's memory, for Copy link, Share and the QR code. The slot also keeps the secret
  sealed under a key of its own the root secret makes (`linkSecretsKey`), so a device that opened
  the clip any way can give the link again, and one holding the content key alone (a read-only
  link's holder) opens none of it.
  The link without it, on a clip no passphrase opens, says the clip opens only with its full link,
  and a link with another key says that key doesn't open it. A link whose secret is cut short says
  it is incomplete, and one carrying any other part after the name (a newer version's) says it
  needs a newer version: either way the page opens nothing, rather than ignore a part it can't
  read. A read-only or write-only link (no name: `#.r1<secret>`, `#.w1<secret>`) whose secret is
  cut short says it is incomplete too.
- **A read-only or write-only link says whether its clip is encrypted.** An encrypted clip's ends
  in `.e1` (`#.r1<secret>.e1`, `#.w1<secret>.e1`), written by the device that gave it. Its holder
  takes no server's word against it (`linkFitsEncryption`): a reader shows nothing of a clip
  handed over as unencrypted, and a sender sends nothing as written, so a server can neither pass
  text of its own off as an encrypted clip's nor be sent in plaintext what was meant to be sealed.
  A link without the part refuses an encrypted clip the same way. Every change of a clip's
  encryption gives each link a new one, so a link's part and its clip never part ways.
- **A read-only link's read slot.** A read-only link of an encrypted clip carries a random 128-bit
  secret in its fragment (`/clip#.r1<secret>.e1`), from which HKDF-SHA-256 makes both the token it
  sends in place of the name and its read slot's key. The read slot wraps the content key alone,
  never the root secret: its holder opens the clip's text, updates and files' keys, but never
  makes the write proof, so the server refuses it every write as to anyone proving no key. The
  slot is bound to the key's id, not the clip's name, which its holder never learns. The clip
  keeps the link's secret sealed under the links' secrets key, as a secret link's, so a device
  that opened the clip any way can give the link again. Turning the link off or replacing it ends
  its holder's access through the server at once, its channels moved; a holder who kept the
  content key could still read ciphertext it got some other way (a leak of the database) until the
  clip gets a new key, which changing or removing its passphrase gives it.

- **A write-only link** (`/clip#.w1<secret>`) opens a page that shows nothing of the clip: a field
  to send text by, and what that tab sent, kept in its memory alone. As it opens and before each
  send it asks the site how to seal for the clip, and on an encrypted clip seals only to an entry
  public key its link's own code fits; otherwise it sends nothing and says the link can't be
  used. Text typed and not sent is the tab's: for an encrypted clip it never goes to storage
  (docs/architecture/saving.md, "Surviving a discarded tab"). The devices
  holding the clip's name merge what was sent into its text, each entry a paragraph, or keep it
  waiting to copy or drop when it doesn't fit.
- **The entry key pair.** Every clip key comes with a P-256 key pair of its own, made new with
  it (`@copypaste/crypto/entry-keys`): what a write-only link's holder sends into the clip is
  sealed to the public key, so neither the server nor the holder itself reads it back, and
  opened with the private key, which the clip keeps wrapped by its content key, bound to the
  public key beside it. The server hands the public key out, so each write-only link keeps a
  code of it its own secret makes (HMAC-SHA-256): its holder seals only to a key that code fits.
  The device giving the link makes that code only of a public key it made itself, or one whose
  private key it unwrapped beside it under the clip's key, never of one a response named alone:
  so a server can't have a link coded for a key of its own.
- **An entry opens only as one a link's holder sent.** The entry public key seals for anyone who
  has it, the server among them, so an entry's key is made of two secrets: the one its sender's
  one-time key and the clip's entry key share (ECDH), and a key the write-only link's own secret
  makes (HKDF-SHA-256), a pre-shared key beside the exchange, as HPKE's PSK mode (RFC 9180)
  authenticates a sender. A device merging entries reads the clip's links with them
  (`GET /api/clip/entries`), opens the secret of each write-only link kept under the clip's key
  (never one listed as written, which a server could have chosen), and opens an entry with each
  in turn: one that opens with none merges nothing and is dropped. So a server can't write text
  of its own into an encrypted clip as an entry. What the holder of a link since turned off or
  replaced sent, and no device opened before then, is dropped with it; a page that opened an
  entry keeps its text while it waits to be copied or dropped, until the page is closed, and
  says so before such a link is turned off or replaced while entries wait. Turning
  a link off is the server's to carry out: it keeps the link's sealed secret, so a server
  working with the link's former holder could still list it, until the clip gets a new key. A
  server can also send a holder's own entry again, until then, reorder entries or withhold one,
  as it can any ciphertext it keeps. An unencrypted clip's entries are taken as written: the
  server holds its text already.

Either way:

- **Cipher.** AES-256-GCM. Each thing sealed under a clip's key is bound, as associated data, to
  what it is (the text, the doc's state or an update, a snapshot of it, a caret, a draft the tab
  keeps) and to the key's id; a file's name and its bytes each to their own label, under a key of
  the file's own, which the clip keeps wrapped under the content key. A slot is bound to the
  clip's name, the key's id, its own id and kind; a link's sealed secret to the key's id and its
  slot's id, or a read-only or write-only link's id and kind. So no ciphertext the server holds
  or relays opens as another kind of thing, for another clip, nor under another key, and no link's
  secret as another link's.
- **What the server sees.** The key id, the slots (each a salt, a count, the wrapped root secret
  and a link's sealed secret), each read-only link's read slot and sealed secret, the entry
  public key, its private key wrapped by the content key and each write-only link's code of it,
  the files' wrapped keys, the write proof's hash, and ciphertext:
  text, file names and file contents are all encrypted. It never sees a passphrase, a link's
  secret, the root secret or the proof itself.
- **The key's proof.** Every request about an encrypted clip sends the proof of the key its device
  holds (`x-clip-key-proof`), which the server compares with the hash it keeps. Only a device
  holding the key can send it, so only it may read or change the clip, but for its creator's few
  settings ([Who may do what](#who-may-do-what)); a `GET` without it gets the clip's locked
  form alone, its slots to open it with.
- **Changing the key.** Its creator, proving the key, gives the clip a new key, or none
  (`POST /api/clip/key`): a new root secret, its slots, every live file's key wrapped again and the
  whole text sealed again, in one write, so the old key and its proof open nothing of it after. A
  slot kept through it keeps its salt, so a device holding that slot's key opens the new key too.
  It may also add a slot (`POST /api/clip/key-slots`). The page turns encryption on with one slot,
  a passphrase's or a link's, and off; turning it on or off while the clip has files is refused.
  From the clip's panel its creator then gives it a passphrase and a secret link, one of each at
  most and one at least: adding one keeps the key, while changing the passphrase, removing it or
  revoking the link gives the clip a new key, so what was dropped opens nothing of it after,
  and moves its live sync to channels of the new key's, so a device it cut off hears nothing
  sent after either ([Live sync](live-sync.md#channels)).
  Changing or removing the passphrase gives the secret link, if any, a new secret too: whoever
  learned the old passphrase may have opened the link's secret sealed beside it, so a link
  shared before stops working, and the panel says so first, the page again after with the new
  link in the address bar. Every change of the key, turning encryption on and off included, gives
  each read-only and write-only link a new one as well (above).
  Every encrypted clip is keyed this way: a save sends `encrypted` only to create a clip, with
  its slots and its key's proof.
- **Keys in a tab.** A tab keeps the key of each clip it unlocked, encrypted or created, in
  memory only, until it is closed or reloaded. Coming back to the clip in the same tab asks for
  nothing, and nor does a new key of the clip that kept the slot it was opened through.
- **Remembered keys.** A device asked to remember a clip keeps, for 7 days, the key of the slot it
  was opened through, a passphrase's or a link's, in IndexedDB as a non-extractable `CryptoKey`
  that can only unwrap: the page can open the slot with it, never read it nor seal into the slot,
  and never stores the passphrase or the link's secret. It opens the clip through new keys that
  keep that slot.
- **Forgetting keys.** A kept key is forgotten when the clip's encryption changes, the clip ends,
  or a load finds the clip unencrypted or under a key without its slot. A remembered key past its 7
  days is never used, and is deleted the next time the browser opens a clip.
- **Changes in flight.** While a tab turns encryption on, nothing it holds leaves as plaintext, to
  the server or the live-sync channel, until the server confirms. An upload names the key id it
  was encrypted with, and is refused unless that matches the clip, so a device that missed an
  encryption change can't store plaintext in an encrypted clip.

## Burn after read

- A burn-after-read clip is deleted only by an explicit `POST /api/clip/open` (the
  "Reveal clip" button). Exactly one request can win; the winner gets the content.
- A `GET` never consumes it, so link-preview bots never burn a clip.
- Files stay downloadable for 10 minutes after the reveal. The winner's request, retried with
  the same `Idempotency-Key`, gets the content again in that time.
- Download links are signed before the clip burns, so a storage failure leaves the clip unread
  rather than lost.
- Before the reveal, a reader gets the clip sealed: which clip it is and at which version, never
  its content. An encrypted one is first unlocked: a reader
  proving none of its key gets its locked form, which doesn't say it burns, and opens one of
  its slots with the passphrase or the link's secret (a wrong one opens nothing); a device that
  already holds the clip's key, or a slot key that opens it, or a link whose secret does, unlocks
  it without asking. Loaded again proving the key, it comes sealed, and only then says it burns
  and offers the reveal, which proves the key too. A clip only links open, at a link without its
  secret or with another, stays locked. The CLI opens the slot the same way, a link's by the
  secret its link carries, else the passphrase's, before it asks to reveal.
- The reveal names the key the reader opened (`expectKeyId`). If the creator changed the key
  since, the server refuses it (`409 encryption`, or `403 keyRequired` as the proof sent is no
  longer the clip's) and deletes nothing; the reader loads the clip again and opens its new key,
  while an older secret link no longer opens it.

**Trade-off.** Anyone with the URL can try passphrases against the passphrase's slot offline,
without burning the clip, so a weak passphrase can be guessed unnoticed. The content itself still
needs the reveal. A secret link's 128-bit secret can't be searched for that way.

## Site password

With `SITE_PASSWORD` set, every request without a valid pass (the unlock cookie, or the CLI's
header below) gets only a password page:
self-contained, no script, none of the app's files, and its own Content Security Policy. API
requests get `401` with the `siteLocked` code.

- A right password sets an HttpOnly cookie valid 30 days, signed with a key derived from the
  password by scrypt, so a stolen cookie can't quickly be turned back into the password.
- Changing the password locks every browser out, and every pass the CLI keeps.
- A wrong password is refused after a second. The app has no rate limit of its own, only the
  host's, so use a long password.
- Only `/api/cron/cleanup`, which checks `CRON_SECRET` itself, and `/api/health`, which returns
  a status only, are reachable without the password, besides the unlock below.
- Anyone opening a clip's link, or a read-only link of it, needs the password too.
- A client that can't hold the cookie (the CLI) posts the password as JSON to `/api/site-unlock`,
  below the base path, and gets the same pass in the body, which it sends in the `x-site-pass`
  header. The lock page's form and this endpoint check the password one way (`attemptUnlock`): the
  same delay for a wrong one, refused with the `sitePasswordWrong` code. The endpoint responds to no
  other origin's script (no CORS), and the CLI keeps the pass, never the password.

Below a base path, the lock covers the app's pages, API, manifest and icons, and Next.js's scripts
and styles where the build serves them below that path too (`assetPrefix`, as `apps/host-next`
does): deployed on its own behind a proxy that forwards the path, nothing of the app loads without
the password. Next.js serves the same files at the site's root as well, by names only the build's
pages list. A host that serves the app inside its own Next.js app keeps `/_next/` for its own pages,
where the app's scripts and styles load without the password. Either way they hold code and the base
path, never a clip nor another setting: the build writes the rest into the server's code alone
(`writtenAtBuild` in `@copypaste/config`).

## Response headers

The proxy (`packages/host/src/proxy`, run by `packages/next/src/proxy`) runs before every
request, static files included, and sets:

- a Content Security Policy, without nonces, so pages stay static. It allows only the origins
  the storage and realtime drivers name;
- `X-Content-Type-Options: nosniff`;
- `Referrer-Policy: no-referrer`;
- a `Permissions-Policy`.

A malformed setting for one of those origins is logged once (`csp_config_error`) and that origin
left out, instead of failing every page.

`Strict-Transport-Security` is the host's job: Vercel sends it; the self-hosted Caddy does too.

## The owner badge

Live sync shows which device is the clip's creator. The creator's channel token includes a badge
signed by the server, and other devices show "Creator" only after the badge verifies and the device
answers a random challenge signed with a per-tab key that never leaves Web Crypto. A copied badge
can't pass. See [Live sync](live-sync.md#presence-and-the-owner).

## Known gaps

- Anyone with the URL can hide the "Creator" label, though never fake it.
- A whole save's announced snapshot is its device's word: one that claims more than its state
  holds makes the other devices skip fetching what they lack, until their next load. Only someone
  with the link can save, who could as well replace the text, and a device's own text never
  counts as saved on it.
- A tab's unsaved text waits in its `sessionStorage` while the page is hidden
  ([Saving](saving.md#surviving-a-discarded-tab)): never as plaintext for text typed under a key,
  but text typed while the clip was unencrypted stays plaintext there even once another device
  encrypts it.
- Encryption keeps a clip's text private, and its changes too: deleting it, saving over it or
  revealing (burning) a burn-after-read one each needs its key's proof (but its creator's
  delete), which only a device holding the key can send.
- A secret link's key is only as private as the link: it sits in the address bar, the browser's
  history, a bookmark, and wherever the link is pasted or shared (a chat, an email, a shell's
  history for the CLI). The key is never sent to the server, but anyone who has the whole link
  has the clip.
- Rate limiting is the host's, as the app has none of its own: the Vercel rule the docs give
  counts per IP, so devices behind one address share it, and the self-hosted stack has none until
  its operator adds one ([Operations](../operations.md#rate-limiting)).
