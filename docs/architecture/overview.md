# How it works

This page is for a developer new to the code, and for anyone who wants to know what happens to
a clip. It names the parts, the terms and the principles, follows one clip from its link to its
expiry, and says how pages and languages are served. The pages under [More](#more) go deeper.

## The parts

```
 Browser ──── HTTPS ────▶ Next.js app ──── DbDriver ────▶ Postgres (copypaste schema)
    │                        │
    │                        ├──── StorageDriver ──▶ object store (R2, S3, …)
    │                        │
    │                        └──── RealtimeDriver ─▶ realtime server
    │                                                  ▲
    ├──── signed links ──────▶ object store            │
    └──── websocket (private channels) ────────────────┘
```

- **The app** (a generated host, on `@copypaste/next`, `@copypaste/host` and `@copypaste/server`;
  `apps/host-next` is the reference one) serves the pages and the API. It is the only thing that
  reads or writes the database.
- **The database** holds clips, their files' records, and the keyed writes already carried out
  (`Idempotency-Key`). Every write goes through a SQL function.
- **The object store** holds attached files. The browser uploads and downloads through short
  links the server signs.
- **The realtime server** relays live changes between the devices on a clip: Supabase Realtime,
  or our own (`apps/realtime-node`).

## Terms

- **Clip name**: what follows `#` in `/clip#<name>`, `slug` in code. Whoever has it has the clip.
- **Clip**: one clip created under a name, identified by the name and its `createdAt`. After a
  clip is deleted or expires, a new clip can take the same name; a request about the old one is
  then refused as `replaced`.
- **Creator**: the device holding the clip's owner token.
- **Sealed**, of a clip (the page's `sealed` phase): a burn-after-read clip not yet revealed.
  Elsewhere _seal_ means encrypt (`sealFile`, `SealedCopy`, `text-sealing.ts`).
- **Locked**: an encrypted clip whose key this tab doesn't hold.
- **Clip address**: the clip's own link, `/clip#<name>` (`clipAddressPath`), which names it. A
  clip's _links_ (`clip_links`, `ClipLink`) are never this: they are its read-only and write-only
  links, below.
- **Secret link**: a clip address carrying a key (`#<name>.k1<secret>`), opening one of the key's
  slots (slot kind `link`).
- **Read-only link** and **write-only link**: a link of the clip's (`clip_links`, `LinkKind`:
  `#.r1<secret>`, `#.w1<secret>`, each ending in `.e1` on an encrypted clip, `HeldLink`) that
  names no clip and grants only its kind's actions (`LINK_GRANTS`). Its **holder** reaches the
  clip by it alone (`/api/clip/by-link`, `HolderLink`, `LinkedClip`); a read-only link's holder is
  the clip's **reader** (`ReaderView`).
- **Client address**: the IP address a request or a live-sync connection came from, as the
  host's proxy writes it in the header `CLIENT_ADDRESS_HEADER` names (`clientAddress`). What one
  address may store, read or hold open is counted by it (`addressOf`, `budgetOf`, the realtime
  server's `addressFull`), an IPv6 address by its /64 (`address_budget_subject`, `usage.ts` in
  `apps/realtime-node`). Never a clip address.
- **Refusal**: an error a person can meet, named by a code in `REFUSALS`.

## Principles

These hold everywhere, each kept by the mechanism it names and explained by the page it links to.
A change that needs to break one is a change of the design, agreed on before any code.

- **The browser never reaches the data directly.** Every read and write goes through a Route
  Handler, as `service_role` (`DbDriver`). The app's tables have RLS on with no policies; only
  `realtime.messages` has policies, admitting a device to the channels its token names. The
  browser reaches file storage only through short-lived links the server issues (on a proxy host
  when one is set; the proxy holds no secret and decides nothing), and Realtime only on the
  private channels of the clip it shows, or of the free name it waits on
  ([Security](security.md)).
- **The clip name is the secret.** Never log a clip name or its content; never put a name in a
  request's path (links carry it in the fragment, `clipAddressPath`; API requests in a header);
  never send it in a `Referer`; never store it as plaintext (browser storage keys come from
  `clipStorageKey`, which hashes it); never render clip data on the server: the clip page is one
  static shell, and the browser loads the clip from the API ([Security](security.md)).
- **One table decides who may do what**: `canDo` in `packages/core/src/clip/access.ts`. Route
  Handlers ask it through `assertCan` and `assertCanWithKey`
  (`packages/server/src/clip-access.ts`), or for a link's holder `requireLinkedClip`
  (`packages/server/src/by-link.ts`), all built on it, and never check ownership inline. A grant
  that outlives the request (a link, a token) is bound to the clip it was granted for, by its id,
  never to its name alone, which another clip can take ([Security](security.md)).
- **Reading never consumes a clip.** A burn-after-read clip is burned only by an explicit
  `POST /api/clip/reveal`, which exactly one request can win (its creator may still delete it, and
  it still expires). A `GET` never changes what a live clip shows: it only renews a clip kept
  while in use (its expiry, never its version, in `find_and_renew_clip`), and deletes one already
  expired, which every request treats as gone ([Burn after read](security.md#burn-after-read)).
- **The server never sees a passphrase, a secret link's key, or the plaintext of an encrypted
  clip**: text, file names and file bytes are all ciphertext, and a link's key travels only in
  the fragment ([Encryption](encryption.md)).
- **Every write is conditional on what it was checked against**, and re-checked on conflict:
  never a check-then-update another request can slip between. [Concurrency](concurrency.md) lists what each
  write is conditional on.
- **The user's text is never lost.** A failed save keeps the text and retries; a clip that
  expires or is deleted while open stays readable on screen ([Saving](saving.md)).
- **Live sync is an enhancement.** Without Realtime the editor still saves and loads through the
  API ([Live sync](live-sync.md)).
- **State the pages of a tab share has one owner that notifies them.** A language switch mounts
  a new page while the old page's saves are still in flight, so what the server told the tab and
  what the tab sent live in one record (`ClipInTab`, its outbox, `TabKeys`) that every write goes
  through and that notifies every page on each change; never two records reconciled on read
  ([The clip page](clip-page.md)).
- **A write whose response is lost is retried unchanged until the server responds to it for good**
  (`sendUntilAnswered` in `@copypaste/client/outbox`), and commits at most once: a write that
  would change something twice carries the `Idempotency-Key` header, which the server stores with
  the change (`once` in `packages/server/src/idempotency.ts`). The server refuses each such write
  sent without the header (400), except a save: it serves text saves too, and carries out one
  sent without the header as new. Text saves have their own
  mechanism, and only the text savers send them (ESLint `no-restricted-properties` on `saveText`
  and `append`, `packages/react/eslint.config.mjs`). [Writes sent
  again](concurrency.md#writes-sent-again) covers each write.
- **Each fact has one source** that everyone who uses it imports: the server, the page, the test
  doubles and the SQL tests. Expiry math and limits live in `@copypaste/core`; each refusal's
  status and words in `REFUSALS` (the database names a refusal by its code). Where a fact must be
  restated (SQL, the docs, `vercel.json`, a standalone page), a test reads both sides. The server
  reaches the database only through the typed functions of `@copypaste/db`, which call SQL
  functions through a `DbDriver`.

## A clip's life

1. A browser opens the clip's link, `/clip#<name>`. The page is one static shell, the same for
   every clip, served from the CDN. The browser reads the name from the URL's fragment, which no
   request carries, and loads the clip from the API, so the server never renders clip content
   and link previews never see it. No other path opens a clip.
2. Typing autosaves. The first save creates the clip, and the creating browser gets an owner
   token that lets it change the clip's settings.
3. Other devices on the same link join the clip's live-sync channel and see changes as they are
   typed. Edits merge through a CRDT (Yjs).
4. The clip expires: after its set lifetime, after it goes unused, or when someone reveals it if
   it burns after reading. Any request that finds it expired deletes it, and a cleanup job
   removes its stored files.

## What a clip holds

By default, text up to 512 KB (encrypted or not) and up to 10 files × 10 MB. Pasting more text
than fits attaches it as a file instead, named by what it holds (JSON, code, CSV, Markdown, …).
Images, PDFs and text files preview in the browser. Each file is deleted 48 hours after its upload
completes, whatever its clip's lifetime, even for a clip kept while in use, so no file is stored
for good. The operator sets these limits ([Configuration](../configuration.md#limits)).

## Clip expiry

Every clip expires. A new clip lasts 15 minutes by default. Anyone with the link can add time to
it, up to 7 days from now; its creator can also give it any lifetime offered, counted from now,
or keep it while in use. These are the defaults; the operator sets what is offered
([Configuration](../configuration.md#limits)).

A clip kept while in use expires a set number of days (7 by default) after it was last opened or
written, give or take a day: a load or a write renews it at most once a day
(`kept_while_used_is_due`), so its expiry is rewritten at most once a day however busy it is. A load renews
it without changing its version, so a device that already holds it still gets a cheap
`304 Not Modified`.

## Pages and languages

- Every page is prerendered once per language (English and Vietnamese) under
  `app/copypaste-app/[lang]`. Static rewrites send each request to the reader's copy on the CDN,
  with no server function and the URL unchanged. The language comes from `?lang=`, then the
  `lang` cookie set by the header's switch, then the browser's language, then the site's own
  (`DEFAULT_LANGUAGE`, English unless it sets another).
- The home page has an address per language (`/` for the site's own, `/?lang=vi` for another),
  named in its `hreflang` links for search engines. It is the only page they index. It also says
  what it is to link previews (Open Graph, Twitter's card) and, in JSON-LD, its common questions
  as it shows them.
- The app serves a `robots.txt`, which keeps crawlers out of the API, and a `sitemap.xml`, which
  lists the home page in each language. Both sit below the app's base path, so they are at the
  site's root only when the app has no base path. A site that serves its own `robots.txt` or
  `sitemap.xml` keeps it: the app's are rewritten to only after the site's files and routes
  (`appFileFallbacks`). With a base path, the site's own `robots.txt` may name the app's
  sitemap.
- Every word a person sees comes from a catalog per language in
  `packages/react/src/shared/i18n/messages`. A language missing an entry fails to compile. The
  switch changes words in place, without a reload that would lose an encrypted clip's key.
- The API responds in English, for developers, with a `code` for every refusal a person can meet.
  The page shows its own words for each code (`REFUSALS` in `@copypaste/core`). Two kinds of
  words stay as they come: device names, which are the user's own, and a refusal without a code
  the page knows, shown in the API's English.
- The manifest makes the site an app a phone or computer can install, opening in a window of its
  own, which other apps share text and files with: a share waits in the browser, and the home page
  puts it in the new clip's form ([Shares from other apps](security.md#shares-from-other-apps)).
- The theme follows the system by default. The header's switch picks light, dark or system; an
  inline script applies it before the page draws. Colors are design tokens in
  `packages/ui/styles.css`, in shadcn/ui's structure, with tokens of our own.

## More

- [Security](security.md)
- [API routes](api.md)
- [Concurrency](concurrency.md)
- [Live sync](live-sync.md)
- [Saving](saving.md)
- [Editor](editor.md)
- [The clip page](clip-page.md)
