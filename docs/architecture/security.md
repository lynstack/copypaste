# Security

This page is for an operator deciding whether to trust a site with private text, and for a
developer changing what a request may do. It says what keeps a clip private, who may do what to
it, how burn after read and the site password work, and which gaps are known. Two pages carry
the details of their own subjects: [Encryption](encryption.md), and
[Read-only and write-only links](links.md).

To report a vulnerability, see [SECURITY.md](../../SECURITY.md).

## The model

**The clip name is the secret.** Whoever has a clip's URL may read and edit it, so the name must
never leak:

- **Not in a page's path.** A link the app makes is `/clip#<name>` (`clipAddressPath`). The name is
  in the fragment, which no request carries, so every clip page loads as `/clip`, below the
  site's base path if it has one.
- **Not in an API request's path.** A request names its clip in the `x-clip-name` header
  (`CLIP_NAME_HEADER`), so an access log in front of the app keeps only `/api/clip` and its
  subroutes.
- **Not in a log.** Log lines name routes by template (`/api/clip/files/[fileId]`).
- **Not in a `Referer`.** The app sends `Referrer-Policy: no-referrer`.
- **Not to a tracker or an error report the host adds.** A page's URL reaches one without its
  hash, and a path the app has no page at reaches one as `/not-found` (`reportedUrl`).
- **Not rendered on the server.** The clip page is one static shell, and the browser loads the
  clip from the API.
- **Not in browser storage.** Storage names a clip only by a hash of its name
  (`clipStorageKey`).

A clip opens only at its link. A path such as `/<name>` is no page and responds 404, so a site's
pages never take a clip's name in their path, and no name is reserved. A name typed there still
reaches the request log of a host or proxy in front of the app (Vercel's, an operator's nginx),
as any typed URL does. It never reaches a tracker or an error report. The self-hosted stack's
Caddy leaves paths out of its log.

Short custom names can be guessed. The app warns about them and suggests a secret link. The
host's rate limit slows guessing; the self-hosted stack has none until its operator adds one. A
clip that must stay private whatever its name needs a
[secret link](encryption.md#a-secret-link-slot): its link carries a key the name alone doesn't.

## Data access

- **The database.** The browser never reaches it. Every read and write goes through the API,
  which runs as `service_role`. Row-level security is on with no policies. The public `anon` and
  `authenticated` roles hold no privilege on any table, and the SQL functions are revoked from
  them. A live-sync token's role, `copypaste_live_sync`, may only read and send on its clip's
  channels.
- **The object store.** The browser reaches it only through short-lived links the server signs.
  An upload link is refused by the store for any size but the declared one. Download links are
  served as attachments, never rendered. Previews render only raster images, PDFs and text.
- **Live sync.** The browser joins only the live-sync channel of the clip it shows, with a token
  granted for that clip ([Live sync](live-sync.md#channels)).

## Who may do what

One table decides it: `canDo` in `@copypaste/core`. The API's routes refuse through functions
built on it: `assertCan` and `assertCanWithKey`, for the requester that `requesterOf` makes of a
request that names the clip, and `requireLinkedClip`, for the requester a link makes its holder
([API routes](api.md)). A route never checks ownership or the key's proof inline.

| Action                                                       | The creator                              | Anyone else with the URL                 |
| ------------------------------------------------------------ | ---------------------------------------- | ---------------------------------------- |
| Read, edit, extend the expiry, delete, attach files, sync    | Yes                                      | Yes, unless the clip burns after reading |
| Turn burn-after-read or encryption on or off                 | Yes                                      | No                                       |
| Pick the clip's lifetime, or keep it while in use            | Yes                                      | No                                       |
| Give, replace or turn off its read-only and write-only links | Yes, unless the clip burns after reading | No                                       |

Reading a clip includes listing its read-only and write-only links (`readLinks`); no link grants
that to its holder.

Before a burn-after-read clip is revealed, anyone else gets it sealed and may only reveal it
([Burn after read](#burn-after-read)).

Three things change who may do what:

- **An encrypted clip** asks for its key's proof as well, for every action except a few of its
  creator's settings. [Encryption](encryption.md#the-keys-proof) lists what needs the proof and
  what a request without it gets.
- **A read-only or write-only link** is a grant of its own. Its holder never has the clip's name
  and may do only what its kind of link grants ([Links](links.md)).
- **A site password** stands in front of everything ([Site password](#site-password)).

**The creator** is the browser holding the clip's owner token. The creating browser makes the
token and sends it with the create, so a retried create still owns the clip; a create that sends
none gets one the server makes, in its response. The server stores only the token's hash and
compares in constant time. Live sync shows which device is the creator, and
[Live sync](live-sync.md#presence-and-the-owner) says how the other devices check it.

**A grant is bound to its clip.** A grant that outlives its request (a file link, a live-sync
token) is bound to the clip it was granted for, by the clip's id (its live-sync channels, its
files' storage paths), never to the name alone. A clip deleted and made again under the same name
is another clip, with another id. A request names a clip by its name and creation time
(`ClipRef`).

## Burn after read

- A burn-after-read clip is deleted only by an explicit `POST /api/clip/reveal` (the
  "Reveal clip" button). Exactly one request can win; the winner gets the content.
- A `GET` never consumes it, so link-preview bots never burn a clip.
- Files stay downloadable for 10 minutes after the reveal. The winner's request, retried with
  the same `Idempotency-Key`, gets the content again in that time.
- Download links are signed before the clip burns, so a storage failure leaves the clip unread
  rather than lost. A site [without files](../file-storage.md#a-site-without-files) leaves a
  clip that holds some unread the same way.
- Before the reveal, a reader gets the clip sealed: which clip it is and at which version, never
  its content.

### An encrypted clip that burns

An encrypted clip is unlocked first, then revealed:

1. A reader proving none of its key gets its
   [locked form](encryption.md#a-request-without-the-proof), which doesn't say it burns.
2. The reader opens one of its slots with the passphrase or the link's secret. A wrong one opens
   nothing. A device unlocks it without asking when it already holds the clip's key, a slot key
   that opens it, or a link whose secret does.
3. Loaded again proving the key, the clip comes sealed. Only then does it say it burns and offer
   the reveal.
4. The reveal proves the key too.

A clip that only links open stays locked at a link without its secret, or with another secret.
The CLI opens the slot the same way before it asks to reveal: a link's slot by the secret its
link carries, else the passphrase's.

The reveal names the key the reader opened (`expectKeyId`). If the creator changed the key
since, the server refuses the reveal and deletes nothing. The refusal is `409 encryption`, or
`403 keyRequired` because the proof sent is no longer the clip's. The reader loads the clip
again and opens its new key, while an older secret link no longer opens it.

**Trade-off.** Anyone with the URL can try passphrases against the passphrase's slot offline,
without burning the clip, so a weak passphrase can be guessed unnoticed. The content itself still
needs the reveal. A secret link's 128-bit secret can't be searched for that way.

## Site password

With `SITE_PASSWORD` set, every request without a valid pass gets only a password page. A pass
is the unlock cookie, or the CLI's header described below. The password page is self-contained:
no script, none of the app's files, and its own Content Security Policy. API requests get `401`
with the `siteLocked` code.

- A right password sets an HttpOnly cookie valid 30 days, signed with a key derived from the
  password by scrypt, so a stolen cookie can't quickly be turned back into the password.
- Changing the password locks every browser out, and every pass the CLI keeps.
- A wrong password is refused after a second. The app has no rate limit of its own, only the
  host's, so use a long password.
- Two routes are reachable without the password, besides the unlock below: `/api/cron/cleanup`,
  which checks `CRON_SECRET` itself, and `/api/health`, which returns a status only.
- Anyone opening a clip's link, or a read-only link of it, needs the password too.

**A client that can't hold the cookie** (the CLI) posts the password as JSON to
`/api/site-unlock`, below the base path. It gets the same pass in the body, and sends it in the
`x-site-pass` header. The lock page's form and this endpoint check the password one way
(`attemptUnlock`): the same delay for a wrong one, refused with the `sitePasswordWrong` code. The
endpoint responds to no other origin's script (no CORS). The CLI keeps the pass, never the
password.

**Below a base path**, the lock covers the app's pages, API and files (its manifest, download
worker and icons). It also covers Next.js's scripts and styles where the build serves them
below that path too (`assetPrefix`), which `apps/host-next` does. Deployed on its own behind a
proxy that forwards the path, nothing of the app then loads without the password. Scripts and
styles load without the password in two places:

- Next.js serves the same files at the site's root as well, by names only the build's pages
  list.
- A host that serves the app inside its own Next.js app keeps `/_next/` for its own pages, and
  the app's scripts and styles load from there.

In both places the files hold code and the base path, never a clip nor another setting. The
build writes the rest into the server's code alone (`writtenAtBuild` in `@copypaste/config`).

## Response headers

The proxy (`packages/host/src/proxy`, run by `packages/next/src/proxy`) runs before every
request, static files included, and sets:

- a Content Security Policy, without nonces, so pages stay static. It allows only the origins
  the settings give the file store (`fileOrigins` in `@copypaste/config`) and the realtime
  server;
- `X-Content-Type-Options: nosniff`;
- `Referrer-Policy: no-referrer`;
- a `Permissions-Policy`.

A missing or malformed setting for one of those origins is logged once (`csp_config_error`) and
that origin left out, instead of failing every page.

`Strict-Transport-Security` is the host's job: Vercel sends it; the self-hosted Caddy does too.

## Shares from other apps

An installed app (its manifest's `display` is `standalone`) is offered in the system's share
sheet, on the platforms whose browsers support it: Chrome and Edge on Android, not Safari on iOS.
An app installed before that is only a shortcut and takes no shares until it is installed again.

- **A share stays in the browser.** The manifest's share target posts to `clip-share/` below the
  base path, a folder no page is in, which a service worker the app serves (`share-worker.js`,
  registered by every page) alone responds in. It stores the title, text, link and files in
  IndexedDB, and sends the browser to the home page (303). Opened with its paste box empty and one
  share waiting, the home page fills the box with it, marked "Shared from another app" with a
  Discard; any other share waits on a card until it is added or discarded. A share is added whole
  or not at all, and deleted once the clip it went into is created. Nothing is sent until the
  person creates the clip, with the options they pick, encryption included.
- **A share is plaintext on the device until it is used**, as any file the person shared from.
  One the home page never used is deleted unseen a day after it arrived (`SHARE_TTL_MS`), when
  the next share arrives or the home page opens. The browser may keep its bytes on disk until it
  compacts its storage.
- **Any site can post to the share target**, as a form can post to any address, and the worker
  can't tell such a post from a share. It only offers what was posted, beside the words "Shared
  from another app", and never creates a clip by itself. What every waiting share holds together
  is at most `SHARE_MAX_BYTES` (128 MB): the worker refuses a larger share, unread when its length
  says so, and drops the oldest to make room for a new one.
- **Without the worker, a share reaches the server.** A browser that never registered it, or
  cleared it with the site's data, posts the share over HTTPS; the proxy sends the browser to the
  home page saying the share failed (`share_error=failed`), before the site lock, without reading
  the body. A host may refuse a body past its own limit first, with its own error page.

## Known gaps

- **The site serves the code that encrypts.** Encryption keeps a clip from a server that stores
  and relays it, not from one that changes the page: a site's operator, or whoever takes over its
  server, could serve a page that sends a key or a clip's plaintext away. No page a site serves
  can rule that out. Someone who can't trust a site's operator runs a site of their own
  ([Self-hosting](../deploy/self-hosting.md)), or uses the CLI, whose code comes from npm and
  never from the site.
- **The Content Security Policy allows inline scripts** (`'unsafe-inline'`, as the static pages
  carry Next.js's own without a nonce). It limits where a script may load from and connect to,
  but would not stop one injected into a page from running, and such a script could read the key
  of the clip the page holds.
- **One part of the encryption would not outlast a large quantum computer**: the P-256 key
  exchange that seals what a write-only link's holder sends
  ([The entry key pair](links.md#the-entry-key-pair)). An entry's key is made of the link's secret
  too, so breaking the exchange opens nothing for the server, which never holds that secret. It
  would open the other senders' entries for a holder of the same write-only link who also got
  their ciphertext, from the server or a copy of it. Everything else is symmetric (AES-256-GCM,
  HKDF and HMAC over SHA-256), which NIST's transition to post-quantum cryptography keeps. A
  quantum search of passphrases or of a link's 128-bit secret is faster in theory only, far out of
  reach in practice ([Encryption](encryption.md#a-passphrase-slot)).
- Anyone with the URL can hide the "Creator" label, though never fake it.
- A whole save's announced snapshot is its device's word: one that claims more than its state
  holds makes the other devices skip fetching what they lack, until their next load. Only someone
  with the link can save, who could as well replace the text, and a device's own text never
  counts as saved on it.
- A tab's unsaved text waits in its `sessionStorage` while the page is hidden
  ([Saving](saving.md#surviving-a-discarded-tab)). Text typed under a key never waits there as
  plaintext. Text typed while the clip was unencrypted stays plaintext there even once another
  device encrypts the clip.
- A secret link's key is only as private as the link: it sits in the address bar, the browser's
  history, a bookmark, and wherever the link is pasted or shared (a chat, an email, a shell's
  history for the CLI). The key is never sent to the server, but anyone who has the whole link
  has the clip.
- Rate limiting is the host's, as the app has none of its own: the Vercel rule the docs give
  counts per IP, so devices behind one address share it, and the self-hosted stack has none until
  its operator adds one ([Limits and abuse](../limits.md#rate-limit)).
- The app bounds what one address stores in a day only by the amounts its host sets, each read by
  the header its proxy writes the address in, which `CLIENT_ADDRESS_HEADER` names (read by
  `clientAddress`). Each SQL function that stores bytes spends them from that address's budgets
  before it writes (`spend_address_budget`): a save of a whole text spends what it adds to the
  clip, and all it writes, as the version it replaces stays on the disk until a vacuum. Each that
  sends a clip spends what it returns first the same way, from the address's day of reads and the
  site's (`spend_read_budget`). Devices behind one address share its budgets, and someone with
  many addresses has many. The table holds a hash of each address and day, for that day
  ([Limits and abuse](../limits.md#what-one-address-may-store-in-a-day)).
- What a server can still do with a write-only link's entries, and with a read-only link it was
  told to turn off, is listed with the links
  ([Links](links.md#what-a-server-can-still-do)).
