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
- it is never rendered on the server: the clip page is one static shell, and the browser loads
  the clip from the API;
- browser storage names a clip only by a hash of it (`clipStorageKey`).

A clip opens only at its link: a path such as `/<name>` is no page (it answers 404), so a site's
pages never take a clip's name in their path, and no name is reserved. A name typed there still
reaches the request log of a host or proxy in front of the app (Vercel's, an operator's nginx),
as any URL typed does; the self-hosted stack's Caddy leaves paths out of its log.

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
built on it, and never check ownership inline.

| Action                                                    | The creator | Anyone else with the URL                 |
| --------------------------------------------------------- | ----------- | ---------------------------------------- |
| Read, edit, extend the expiry, delete, attach files, sync | Yes         | Yes, unless the clip burns after reading |
| Turn burn-after-read or encryption on or off              | Yes         | No                                       |
| Pick the clip's lifetime, or keep it while in use         | Yes         | No                                       |

Before a burn-after-read clip is revealed, anyone else gets it sealed and may only reveal it.

**The creator** is the browser holding the clip's owner token. The creating browser makes the
token and sends it with the create, so a retried create still owns the clip; the server stores
only its hash and compares in constant time.

A grant that outlives its request (a file link, a live-sync token) is bound to the clip it was
granted for, by its creation time, never to the name alone: a clip deleted and made again under
the same name is another clip.

## Encryption

Encryption is end to end, in the browser. A clip's key is made one of two ways, its creator's
choice (one per clip: turning on the other re-encrypts it, and the first no longer opens it):

- **A passphrase.** The key is derived from it by PBKDF2-SHA-256 at 600,000 iterations. Each clip
  stores its iteration count, so a later increase never locks out older clips. The passphrase is
  shared apart from the link.
- **A secret link.** The key is made from a random 128-bit secret by HKDF-SHA-256 (with the
  clip's salt, `@copypaste/crypto/link-key`), and the secret travels in the link's fragment
  after the name: `/clip#<name>.k1<secret>`. No request carries a fragment, so the server never
  gets it; the page holds it in the address bar and in the tab's memory, for Copy link, Share
  and the QR code. The link without it says the clip opens only with its full link, and a link
  with another key says that key doesn't open it; neither offers a passphrase field. A link whose
  secret is cut short says it is incomplete, and one carrying any other part after the name (a
  newer version's) says it needs a newer version: either way the page opens nothing, rather
  than ignore a part it can't read.

Either way:

- **Cipher.** AES-256-GCM.
- **What the server sees.** Only the salt, how the key is made (`key_kind`: `passphrase` or
  `link`), a passphrase's iteration count, and ciphertext: text, file names and file contents
  are all encrypted. It never sees a passphrase or a link's secret.
- **Keys in a tab.** A tab keeps the key of each clip it unlocked, encrypted or created, in
  memory only, until it is closed or reloaded. Coming back to the clip in the same tab asks for
  no passphrase.
- **Remembered keys.** A device asked to remember a clip opens it without the passphrase for 7
  days. It keeps the derived key in IndexedDB as a non-extractable `CryptoKey`, which the page can
  use but never read, and never the passphrase itself. A secret link's clip offers no remembering:
  its link is how one opens it again.
- **Forgetting keys.** A kept key is forgotten when the clip's encryption changes, the clip ends,
  or a load finds the name plain or under another key. A remembered key past its 7 days is
  never used, and is deleted the next time the browser opens a clip.
- **Changes in flight.** While a tab turns encryption on, nothing it holds leaves in plain, to
  the server or the live-sync channel, until the server confirms. An upload names the salt it
  was encrypted with, and is refused unless that matches the clip, so a device that missed an
  encryption change can't store plaintext in an encrypted clip. Encryption can't change while a
  clip has files.

## Burn after read

- A burn-after-read clip is deleted only by an explicit `POST /api/clip/open` (the
  "Reveal clip" button). Exactly one request can win; the winner gets the content.
- A `GET` never consumes it, so link-preview bots never burn a clip.
- Files stay downloadable for 10 minutes after the reveal. The winner's request sent again with
  the same `Idempotency-Key` gets the content again in that time.
- Download links are signed before the clip burns, so a storage failure leaves the clip unread
  rather than lost.
- Before the reveal, a reader gets the clip sealed. An encrypted one comes with its salt, how its
  key is made, and a key check (a known text sealed under its key, which every encrypted clip
  has). The page and the CLI ask for the passphrase, or take the key the link carries, and try
  it on the key check first, so a wrong one reveals nothing; a device that already holds the
  clip's key, or a link whose key opens it, reveals it without asking. A link without the key, or
  with another, offers no reveal.
- The reveal names the key the reader checked (`expectSalt`), a passphrase's or its link's. If
  the creator changed the key since, the server refuses it (`409 encryption`) and deletes
  nothing; the reader loads the clip again and checks a passphrase on its new key check, while
  the older secret link no longer opens it.

**Trade-off.** Anyone with the URL can try passphrases against the key check offline, without
burning the clip, so a weak passphrase can be guessed unnoticed. The content itself still needs
the reveal. A secret link's 128-bit key can't be searched for that way.

## Site password

With `SITE_PASSWORD` set, every request without a valid pass (the unlock cookie, or the CLI's
header below) gets only a password page:
self-contained, no script, none of the app's files, and its own Content Security Policy. API
requests get `401` with the `siteLocked` code.

- A right password sets an HttpOnly cookie valid 30 days, signed with a key derived from the
  password by scrypt, so a stolen cookie can't quickly be turned back into the password.
- Changing the password locks every browser out, and every pass the CLI keeps.
- A wrong password is answered after a second. The app has no rate limit of its own, only the
  host's, so use a long password.
- Only `/api/cron/cleanup`, which checks `CRON_SECRET` itself, and `/api/health`, which answers
  a status only, are reachable without the password, besides the unlock below.
- Anyone opening a shared clip link needs the password too.
- A client that can't hold the cookie (the CLI) posts the password as JSON to `/api/site-unlock`,
  below the base path, and gets the same pass in the body, which it sends in the `x-site-pass`
  header. The lock page's form and this endpoint check the password one way (`attemptUnlock`):
  the same delay for a wrong one, refused with the `sitePasswordWrong` code. The endpoint answers
  no other origin's script (no CORS), and the CLI keeps the pass, never the password.

Below a base path, the lock covers the app's pages, API, manifest and icons, and Next.js's scripts
and styles where the build serves them below that path too (`assetPrefix`, as `apps/host-next`
does): deployed on its own behind a proxy that forwards the path, nothing of the app loads without
the password. Next.js answers the same files at the site's root as well, by names only the build's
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
  with the link can save, who could as well replace the text, and a device's own words never
  count as saved on it.
- A tab's unsaved words wait in its `sessionStorage` while the page is hidden
  ([Saving](saving.md#surviving-a-discarded-tab)): never in plain for words typed under a key,
  but words typed while the clip was plain stay in plain there even once another device encrypts
  it.
- Encryption keeps a clip's words private, not the clip: anyone with its name alone can delete
  it, save over it with words of their own, or reveal (burn) a burn-after-read one, without its
  passphrase or its link's key. Every one of these is open to whoever has the name
  ([The model](#the-model)), and the server, which never holds the key, can't tell a reader with
  the key from one without.
- A secret link's key is only as private as the link: it sits in the address bar, the browser's
  history, a bookmark, and wherever the link is pasted or shared (a chat, an email, a shell's
  history for the CLI). The key is never sent to the server, but anyone who has the whole link
  has the clip.
- Rate limiting is the host's, as the app has none of its own: the Vercel rule the docs give
  counts per IP, so devices behind one address share it, and the self-hosted stack has none until
  its operator adds one ([Operations](../operations.md#rate-limiting)).
