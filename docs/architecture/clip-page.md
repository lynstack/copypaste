# The clip page

This page is for a developer changing the clip page (`packages/react/src/pages/clip`). It says what
a tab holds, how its pages share it, which module each write goes through, and how the page is
tested. [Saving](saving.md), [Concurrency](concurrency.md) and [Live sync](live-sync.md) describe
the behavior this code carries out.

The page broke most where the pages of one tab share state and where a write's response is lost.
`ClipInTab` and its outbox answer both: a change extends them, and never goes around them. Paths
below are from the page's folder, unless they start at the repository's root.

## Terms

- **Tab**: one browser tab. What the tab holds for a clip lives in one `ClipInTab` (per clip
  name) and in `TabKeys` (the keys the tab holds), but for the exceptions [Model](#model) names.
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

## Model

- `model/session/` holds what the page knows about the clip: the session, its loads, actions,
  the live-sync channel (`use-clip-channel.ts`), and `ClipInTab` (with `TabKeys` in
  `shared/crypto`). `model/text/` holds the text: the Yjs doc, saves and appends, drafts kept in
  the tab, and rescued text. `model/files/` holds the files and their uploads. `model/reader/`
  holds a read-only link's page, `model/sender/` a write-only link's, and `model/transfer/` the
  files sent straight between devices and the list a browser keeps of them.
- A write that other writes or the page wait on (burn-after-read, the expiry, encryption,
  deleting, revealing) goes through `ClipInTab.send`, tagged as a `TabWrite` (one lane per kind).
  Code that depends on one that may still commit asks the outbox (`TabBurn.isOrMayBecomeBurn`,
  `newKeyRetried`, `stuckWrite`). A new kind of such write is a new `TabWrite` entry, never a
  list of its own. One entry is not a write: after a burn change refused as `settingChanged`,
  the load that settles it goes through the burn lane too, so the next change waits for it.
- What the outbox can't hold lives beside it in `ClipInTab`:
  - `turningEncryptionOn` (`whileEncrypting`), as a turn-on holds text back from the moment it is
    asked for, while its key is derived and while its save waits in the session's queue, and also
    on a clip not created yet, which sends no write at all;
  - `lastEncryption`, the key a session in this tab encrypted the clip under, until the tab's key
    changes;
  - `burn` (`TabBurn`), its record of which burn choice is the tab's newest, and the clip a reveal
    here burned and what it showed (`shareRevealed`, `noteRevealBurned`);
  - `expiry` (`TabSetting`), the newest expiry version in the sessions' responses;
  - the rescued text a closed editor hands to the next (`handOverWords`, `claimWords`);
  - news held for the page that next shows a clip (`holdNewsFor`);
  - `transfers` (`TabTransfers`), below.
- Three things a tab holds live outside `ClipInTab`: the keys (`TabKeys`); the text a write-only
  link's holder hasn't sent, which names no clip (`model/sender/unsent-text.ts`, below); and
  uploads, each page's own (`useUploads`): a page mounted by a language switch doesn't list the
  old page's, which stop when that page's effects are cleaned up.
- Burn-after-read chosen on a name with no clip yet belongs to the tab (`TabBurn.forNewClip`).
  Every page shows it, and the create that makes the clip carries it. `TabBurn` settles the
  choice in these steps:
  - The choice is for a clip made after the newest clip the choosing page knew gone
    (`chooseForNewClip`, `newestFoundBy`): one the tab had found before a load of that page found
    the name free.
  - `settle` runs for every clip a page of the tab takes, by any response or load, or finds
    sealed. The first clip made after that gone clip settles the choice. A late response about a
    clip deleted since doesn't.
  - The tab's own clip is one this device owns, found after the tab sent a create
    (`noteCreateSent`), whether the create's response came or was lost. When burn-after-read was
    chosen again while the create was in flight, the clip lacks the setting chosen last: `settle`
    returns it, and the caller sends it as a change of that clip.
  - Ownership is the device's, so a clip another tab of the same browser made counts as the
    tab's own.
  - Of a clip made elsewhere, every page says burn-after-read isn't on when it was chosen and the
    clip doesn't have it.
- Writes nothing waits on are retried through `sendUntilAnswered` alone: uploads, file removals,
  a link given or turned off (`use-holder-link.ts`) and what a write-only link's holder sends
  (`use-sender.ts`). Dropping entries unmerged (`api.dropEntries`, `EntryMerger.discard`) is sent
  once, neither retried nor keyed: it names the entries it takes, so the person may ask again
  after a failure, and a copy sent after one that committed is refused as `entriesChanged`, which
  the page takes as done.
- What write-only links' holders send into the clip (its entries) is merged by the session's
  `EntryMerger` (`model/text/entry-merger.ts`): the append that merges them is built apart from
  the doc (`ClipText.toAppendMerging`) and takes them from the clip in the same write, and the doc
  takes their text only once the server stored it. Never insert an entry into the doc first: two
  pages or devices would each show it, and only one append takes it.
- The text a write-only link's holder typed and hasn't sent is the tab's (`useUnsentText`,
  `model/sender/unsent-text.ts`), one record every page of the link shows and changes, kept in
  storage through `keepDrafts` only for a link that says its clip isn't encrypted.
- The files sent straight between this tab and another device (`TabTransfers`, `ClipInTab.transfers`)
  are the tab's: every page shows them, the page showing the clip carries their signals, and a
  language switch tells the other end the new page's presence key
  ([Direct transfer](direct-transfer.md)).
- What may leave the browser is decided by one method, `keptBack`, for text saves, appends, the
  broadcast and uploads alike, but for two saves that seal without asking it
  (`sealWithoutKeptBack`): an empty start (`empty-clip.ts`), which holds no text, and a change of
  key (`save-under-key.ts`), which `keptBack` would refuse until it commits. What may reach the
  tab's storage is decided apart, by `wordsStorable` and `plainWordsStorable`. Whether the tab
  may take an action on a clip it shows is decided by `canDo` (through `tabMay`); a phase only
  says whether there is a clip to ask it of (`EntryMerger.mayMerge`).

## Tests

- `ui/clip-editor-*.test.tsx` render whole editors against the doubles in the page's `test` folder: a fake server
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
  decryption by its marker), `holdNextAppend` or `holdUploads` (`held-requests.ts`); releasing
  it lets what it triggers complete inside `act`. React rendering outside `act` fails the test
  (`packages/react/test/setup.ts`), because an effect's focus on a hidden page would nest `act`
  inside React's own work.
- The fake server commits a write once per `Idempotency-Key` and answers a retry from the stored
  copy, as the routes do (`once` in `fake-server.ts`), each route from a record of the kinds of
  write it records alone (`CarriedOut`). `world.loseNextAnswer` commits a write and
  drops its response; a status of 500 or more is returned as is, never a
  stored response, even when an earlier attempt of the write committed.
- Each test of a refusal, a sealed or locked clip, or a lost response asserts both what the person
  sees (the screen, the rescued text) and what reached the server, and fails when the fake's
  matching rule is switched off. Every feature's cases include two pages of one tab (`openTab()`
  again, as after a language switch, with the old page's writes still in flight).
