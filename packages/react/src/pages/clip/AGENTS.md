# Clip Page — Agent Instructions

Scoped to `packages/react/src/pages/clip/`. The root `AGENTS.md` applies too. This page broke most
where the pages of one tab share state and where a write's response is lost: use `ClipInTab` and
its outbox for both. Extend them; never go around them.

## Terms

- **Tab**: one browser tab. Everything the tab holds for a clip lives in one `ClipInTab` (per
  clip name) and in `TabKeys` (the keys the tab holds).
- **Page**: one mounted clip page. A tab can hold two pages of the same clip at once: a language
  switch mounts a new page while Next.js keeps the old one, whose saves are still in flight.
- **Session**: a page's `ClipSession`, which loads the clip, autosaves and syncs it. "The
  sessions" of a `ClipInTab` are those of every page in the tab.
- **Committed** ("landed" in older comments): the server applied the write. **Response lost**
  ("answer lost"): the request may or may not have committed; it is retried unchanged.
- **Held back** (`keptBack`): text or file bytes that may not leave the browser yet, e.g. while
  encryption is being turned on, so no plaintext is sent.
- **Rescued text** (`Rescued`): text a closed editor or a refused save gave up, offered to the
  person to copy rather than lost.

Use these terms, and the root file's standard ones, in new comments. When you edit a comment
that uses an older phrasing ("goes again", "in plain", "words" for text), rewrite it in these
terms as part of the change. Identifiers keep their names (`rescuedWords`, `turnOnAnswerLost`)
unless renamed on purpose.

## Model

- `model/session/` holds what the page knows about the clip: the session, its loads, actions,
  the live-sync channel (`use-clip-channel.ts`), and `ClipInTab` (with `TabKeys` in
  `shared/crypto`). `model/text/` holds the text: the Yjs doc, saves and appends, drafts kept in
  the tab, and rescued text. `model/files/` holds uploads.
- A write that other writes or the page wait on (burn-after-read, the expiry, encryption,
  deleting, revealing) goes through `ClipInTab.send`, tagged as a `TabWrite` (one lane per kind).
  Code that depends on one that may still commit asks the outbox (`TabBurn.mayTurnOn`,
  `turnOnAnswerLost`, `stuckWrite`). A new kind of such write is a new `TabWrite` entry, never a
  list of its own.
- `turningEncryptionOn` is the one counter kept outside the outbox (`whileEncrypting`): a turn-on
  holds text back from the moment it is asked for, while its key is derived and while its save
  waits in the session's queue, and also on a clip not created yet, which sends no write at all.
- Uploads and file removals are retried through `sendUntilAnswered` alone; nothing waits on them.
- What write-only links' holders send into the clip (its entries) is merged by the session's
  `EntryMerger` (`model/text/entry-merger.ts`): the append that merges them is built apart from
  the doc (`ClipText.toAppendMerging`) and takes them from the clip in the same write, and the doc
  takes their text only once the server stored it. Never insert an entry into the doc first: two
  pages or devices would each show it, and only one append takes it.
- The text a write-only link's holder typed and hasn't sent is the tab's (`useUnsentText`,
  `model/sender/unsent-text.ts`), one record every page of the link shows and changes, kept in
  storage through `keepDrafts` only for a link that says its clip isn't encrypted.
- What may leave the browser is decided by one method, `keptBack`, for text saves, appends, the
  broadcast and uploads alike. What the tab may do is decided by `canDo` (through `tabMay`),
  never from a phase or a flag.

## Tests

The general rules are in the
[copypaste-testing](../../../../../.claude/skills/copypaste-testing/SKILL.md) skill.
On this page:

- `ui/clip-editor-*.test.tsx` render whole editors against the doubles in `test/`: a fake server
  (`fake-api.ts`, `fake-saves.ts`, `fake-server.ts`), fake Realtime channels (`fake-realtime.ts`)
  and fake crypto, sharing one `world` (`fake-world.ts`). `openTab()` opens another tab or
  device; `advance` moves the fake clock.
- The fake server answers as `@copypaste/server` does: it calls `canDo` and `deniedCode`. Where
  it restates a rule (the version and beside-save checks, the catch-up, the key, which channel
  hears an announcement), the code it mirrors changes with it in one commit. Shared cases in
  `@copypaste/protocol/cases` pin what it restates, each run by the fake's tests and by the
  routes' or the SQL tests; `packages/protocol/cases/index.ts` lists the tables. A new rule is a
  case there.
- A test holds a request in flight with `holdAt` (a gate of `world`), `holdMarked` (a save or a
  decryption by its marker), `holdNextAppend` or `holdUploads` (`test/held-requests.ts`); releasing
  it lets what it triggers complete inside `act`. React rendering outside `act` fails the test
  (`packages/react/test/setup.ts`), because an effect's focus on a hidden page would nest `act`
  inside React's own work.
- The fake server commits a write once per `Idempotency-Key` and answers a retry from the stored
  copy, as the routes do (`once` in `fake-server.ts`). `world.loseNextAnswer` commits a write and
  drops its response; a status of 500 or more is returned as is, never a
  stored response, even when an earlier attempt of the write committed.
- Each test of a refusal, a sealed or locked clip, or a lost response asserts both what the person
  sees (the screen, the rescued text) and what reached the server, and fails when the fake's
  matching rule is switched off. Every feature's cases include two pages of one tab (`openTab()`
  again, as after a language switch, with the old page's writes still in flight).
