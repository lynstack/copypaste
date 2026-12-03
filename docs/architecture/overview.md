# How it works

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

## Principles

The rules that hold everywhere, such as "the clip name is the secret", have one list, each with
the mechanism that keeps it and the page that explains it: [AGENTS.md's
Architecture](../../AGENTS.md#architecture). [Security](security.md),
[Concurrency](concurrency.md), [Saving](saving.md) and [Live sync](live-sync.md) say how each is
carried out.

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
written. A load renews it at most once a day, without changing its version, so a device that
already holds it still gets a cheap `304 Not Modified`. A write renews it too.

## Pages and languages

- Every page is prerendered once per language (English and Vietnamese) under
  `app/copypaste-app/[lang]`. Static rewrites send each request to the reader's copy on the CDN,
  with no server function and the URL unchanged. The language comes from `?lang=`, then the
  `lang` cookie set by the header's switch, then the browser's language, then English.
- The home page has an address per language (`/` and `/?lang=vi`), named in its `hreflang` links
  for search engines.
- Every word a person sees comes from a catalog per language in
  `packages/react/src/shared/i18n/messages`. A language missing an entry fails to compile. The
  switch changes words in place, without a reload that would lose an encrypted clip's key.
- The API responds in English, for developers, with a `code` for every refusal a person can meet.
  The page shows its own words for each code (`REFUSALS` in `@copypaste/core`). Two kinds of
  words stay as they come: device names, which are the user's own, and a refusal without a code
  the page knows, shown in the API's English.
- The theme follows the system by default. The header's switch picks light, dark or system; an
  inline script applies it before the page draws. Colors are design tokens in
  `packages/ui/styles.css`, in shadcn/ui's structure, with tokens of our own.

## More

- [Security](security.md)
- [Concurrency](concurrency.md)
- [Live sync](live-sync.md)
- [Saving](saving.md)
- [Editor](editor.md)
