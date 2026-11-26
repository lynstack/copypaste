# Clip Page — Agent Instructions

Scoped to `packages/react/src/pages/clip/`. The root `AGENTS.md` applies too. This page broke most
where the pages of a tab share state and where a write's answer is lost: use `ClipInTab` and its
outbox for both, extend them, never go around them.

## Model

- `model/session/` holds what the page knows about the clip: the session (`ClipSession`), its
  loads, actions, the live-sync channel (`use-clip-channel.ts`), and the record the pages of one
  tab share (`ClipInTab`, with `TabKeys` in `shared/crypto`). `model/text/` holds the text: the
  Yjs doc, saves and appends, drafts kept in the tab, words offered back when a save can't land.
  `model/files/` holds uploads.
- A write other writes or the page wait on (burn-after-read, the expiry, encryption, deleting,
  revealing) goes through `ClipInTab.send`, tagged as a `TabWrite` (one lane per kind): what
  depends on one that may still land asks the outbox (`TabBurn.mayTurnOn`, `turnOnAnswerLost`,
  `stuckWrite`). A new kind of such write is a new `TabWrite` entry, never a list of its own.
  `turningEncryptionOn` alone counts on its own (`whileEncrypting`): a turn-on holds words back
  from when it is asked for, while its key is derived and its save waits for the session's queue,
  and on a clip not created yet, which sends no write at all.
  Uploads and file removals go again through `sendUntilAnswered` alone, nothing waiting on them.
- What may leave the browser is asked of one method, `keptBack`, by text saves, appends, the
  broadcast and uploads alike. What the tab may do is asked of `canDo`, never decided from a
  phase or a flag.

## Tests

- `ui/clip-editor-*.test.tsx` render whole editors against the doubles in `test/`: a fake server
  (`fake-api.ts`, `fake-saves.ts`, `fake-server.ts`), fake Realtime channels (`fake-realtime.ts`)
  and fake crypto, sharing one `world` (`fake-world.ts`). `openTab()` opens another tab or
  device; `advance` moves the fake clock.
- The fake server answers as `@copypaste/server` does: it asks `canDo` and `DENIED_CODE`, and
  where it restates a rule (the version and beside-save checks, the catch-up, the key, which channel
  hears an announcement), the code it mirrors changes with it in one commit. Shared cases in
  `@copypaste/protocol/cases` pin what it restates, each run by the fake's tests and by the routes'
  or the SQL tests; `packages/protocol/cases/index.ts` lists the tables. A new rule is a case
  there.
- A test holds a request on its way with `holdAt` (a gate of `world`), `holdMarked` (a save or a
  decryption by its marker), `holdNextAppend` or `holdUploads` (`test/held-requests.ts`), whose
  release lets what it sets off land inside act. React rendering outside act fails the test
  (`packages/react/test/setup.ts`): there an effect's focus on a hidden page nests act inside
  React's own work.
- The fake server carries out a write once per `Idempotency-Key` and answers a copy again as the
  routes do (`once` in `fake-server.ts`); `world.loseNextAnswer` lands a write and drops its
  answer, and a failing status of 500 or more answers no copy at all.
- Each test of a refusal, a sealed or locked clip or a lost answer asserts what the person sees
  (the screen, the words offered back) and what reached the server, and fails when the fake's
  matching rule is switched off. Every feature's cases include two pages of one tab (`openTab()`
  again, as after a language switch, the old page's writes still going).
