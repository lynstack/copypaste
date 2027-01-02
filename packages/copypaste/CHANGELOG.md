# @lynstack/copypaste

## 0.9.0

### Minor Changes

- 4a7196f: The app takes the teal theme of [Gốm](https://github.com/lynstack/gom) 0.6, its default, in place of
  violet: its colors, its logo, the icons of the installed app and the password page. Corners are a
  little rounder, and what floats over the page casts a clearer shadow.

  On a phone, a clip's settings say under Burn after read what it does, and their devices' row shows
  how many more devices there are than it has avatars for.

  A file dropped beside the new clip's form, or beside the clip, no longer opens in the browser in place
  of the page.

  Update your host:

  - Its tab icons are its own files: to take the teal ones, copy `favicon.ico`, `icon.svg` and
    `apple-icon.png` from a newly generated host's `app/`.
  - If it sets `BRAND_COLOR_LIGHT` or `BRAND_COLOR_DARK`, build it before you deploy: each is checked
    against the new theme's surfaces, and the build says so if text in it no longer reads.

### Patch Changes

- c78860f: Opening a clip by its name from another clip's page shows it. The address changed, but the page went
  on showing the first clip, so what was typed next went into that one.
- bcc1356: Text typed in the home page's box before the page finishes loading, as on a slow connection, is kept
  and goes in the clip. It was erased, and Create clip then made an empty one. A clip's name typed that
  early in "Have a clip name?" or the header is kept too. Create clip, pressed that early, does nothing
  rather than reload the page.

## 0.8.0

### Minor Changes

- ffbcd2d: The clip's editor follows Obsidian 1.16:

  - Cells copied from a spreadsheet, a web page or a Markdown table are pasted in a table's cells,
    each in its own, adding the rows and columns they need. One value pasted over several cells fills
    them all, where it filled the first and emptied the others.
  - Lines pasted in a quote stay in it, and a list pasted after an item's marker doesn't repeat it.
  - Bold, italic, strikethrough and code pressed away from any word write nothing until you type: the
    next text gets the format, and Enter leaves it. On Android they still open an empty pair.
  - At the end of formatted text, a format's button removes the format. Its shortcut still moves past.
  - In Chinese, Japanese, Thai, Lao, Khmer and Myanmar, a format goes on the text typed next, not on
    the whole run of characters around the caret, and brackets, quotes and Markdown's marks close as
    they are typed.
  - A heading in a task (`- [ ] # Item`) shows as a heading.

## 0.7.0

### Minor Changes

- e40b394: The app is drawn with [Gốm](https://github.com/lynstack/gom), our design system
  (`@lynstack/gom-react`, installed with the package): its buttons, fields, menus, panels, sheets and
  notices, its corners, its icons and its colors in the violet theme. The layout stays as it was.

  - The tooltips of the text's toolbar draw each format's shortcut key by key.
  - A notice raised while the clip's settings are open on a phone stands over them, and a button
    closes every notice when there are several.
  - The QR code of a clip's link has the full quiet zone that scanners are made for.

  A host no longer installs `@ark-ui/react` for the app: remove it from its `package.json` unless it
  uses it itself.

  A new site loads the typeface Be Vietnam Pro in place of Inter and Geist Mono. A host that exists
  keeps the typeface it loads: to take the new one, load `Be_Vietnam_Pro` in `ui/fonts.ts`, at the
  weights 400, 500 and 600, and name it in `--ui-font-sans` in `ui/globals.css`. Code is now shown in
  the system's monospaced font, so `--ui-font-mono` does nothing: remove it, and the font it names.

### Patch Changes

- 51706af: The button that jumps to a clip's files shows in color while a file goes up or is sent directly, and
  in red once one failed, as it was meant to: its own gray hid both.

## 0.6.0

### Minor Changes

- 4196ee7: A clip's setting stays open when the screen crosses the width where its settings move between the
  header and the sheet, as when a tablet is turned or a window resized: a passphrase half typed, a
  confirm asked or the expiry's choices stay as they were, with focus on the same control, and a
  change still being made stays busy instead of offering to be made again.

### Patch Changes

- 695355d: A new site installs Next.js 16.5.3, Ark UI 5.40.3, `postgres` 4.3.0, `@supabase/postgrest-js`
  2.120.1, OpenTelemetry 3.2.0 and pnpm 12.30.1, and live sync on Supabase is built on
  `@supabase/realtime-js` 2.120.1.

  A host that exists keeps the versions it has: to take these, change them in its `package.json`
  and install.

## 0.5.1

### Patch Changes

- f320196: On a phone, the line under a clip's text no longer floats above the bottom of the screen, with text
  showing below it, after you leave the page while typing. The bar with Copy link and the settings
  comes back as the keyboard closes.

## 0.5.0

### Minor Changes

- b94a405: A clip kept while in use is renewed by a write as by a load: at most once a day, once less than
  its window less a day is left. Such a clip now expires its set number of days after it was last
  used, give or take a day, and a busy one writes the database less.

  Update your host: run `pnpm db:migrate` before you deploy.

- ce1217b: The site's two limits that summed a row per address or per file on every request now keep their
  total as they go: what the site sent today (`SITE_DAILY_READS_MB`), checked on every load, and what
  its files take (`FILE_STORAGE_LIMIT_MB`), checked on every upload under a lock all uploads share.
  Both cost the same however many addresses or files the site has.

  - On the day you deploy this, loads sent before it don't count toward `SITE_DAILY_READS_MB`.
  - The nightly vacuum is scheduled again with the two new tables, at 20:32 UTC: if you moved it to
    another hour, move it again (docs/operations.md, "Nightly vacuum").

  Update your host: run `pnpm db:migrate` before you deploy.

### Patch Changes

- 94695df: In a table, the caret shows in its cell after Enter, Up or Down moves it there, instead of at the
  corner of the row, and what an IME composes there stays in the cell. Another device's caret at
  either end of a cell's text shows too, where it was hidden.

## 0.4.0

### Minor Changes

- 8117687: The clip's editor shows Markdown's markup the way Obsidian's Live Preview does: a span's
  or a link's markup shows while the caret touches it, either edge included, and a code block shows
  its fences while the caret is anywhere in it, its fence lines staying as the box's edges. Bullets
  show as dots and `---` as a rule. A code block names its language on a button that copies its
  code, and its code is highlighted, each language loading with the first block that names it.
- 87ed3ff: The clip's editor has a formatting toolbar, with the buttons of Obsidian's mobile toolbar
  in its order: undo and redo, a heading's level from a menu, bold, italic, strikethrough, code,
  quotes, links, three kinds of list, a list item's indent and unindent, and code blocks, each with
  a keyboard shortcut and working as Obsidian's command of the same name does. On a touch screen the
  buttons sit over the keyboard while typing. Headings show by their size, and a task's `[ ]` shows
  as a box that ticks it. The text stays the Markdown typed, so copying gives it back as it was.
  Typing a bracket, a quote or one of Markdown's marks closes it, and a third backtick closes its
  code block, as in Obsidian.
- 8117687: The clip's editor has Obsidian's three views of a note. The toolbar's choice of Formatted
  or Source shows the text in Source mode, every character as typed and still styled, in place of
  the Raw text view; the browser keeps that one choice for every clip, where it kept one per clip,
  and a clip of data or code now opens formatted like any other. A read-only link's holder, and
  anyone whose clip burned or ended, reads it in Reading view, which never shows a link's or a
  format's syntax where the selection is. A press on a link drawn without its syntax now opens it,
  as in Obsidian; where the syntax shows, Ctrl-click (Cmd-click on a Mac) still does. The button
  under the text that opened the link at the caret is gone with it.
- 8117687: The clip's editor shows a Markdown table as a grid and edits it in its cells, as
  Obsidian's table editor does: Tab and Shift-Tab move between cells, Enter goes to the cell below,
  and both add a row past the last one; Backspace under a table selects it, then deletes it. A right
  click or a long press in a cell, or the toolbar's new table button, opens a menu that adds, moves,
  duplicates and deletes rows and columns, aligns a column and sorts by it. The same button inserts
  a table. The table's Markdown is kept aligned as it is edited, and a line with no `|` under a
  table ends it.
- 8117687: The clip's text is as tall as it is long and scrolls with the page, where it scrolled
  inside a box of its own that could be dragged taller. The toolbar stays at the top of the screen
  and the line with the save's state at its bottom while a long text scrolls, and a reader keeps
  their place when another device changes the text above it. The choice of Formatted or Source sits
  at the toolbar's end, and on narrower screens its last formats move into a More menu, so the
  toolbar keeps to one row. On a touch screen, the row over the keyboard ends in a button that puts
  the keyboard away.
- 8117687: A clip's files sit in a card of their own under its text, in two columns side by side on
  wide screens: the attached files, with Attach and the site's limits, and the files sent directly,
  with Send directly and their history. Each column says what to do while it is empty, the attached
  files light up while files are dragged over the page, and a long list shows five rows until asked
  for all. Each file shows its kind, a tile of its extension in a color of its kind and words such
  as "PNG image" in place of its MIME type, and a narrow column shows a row's actions as icons. The
  two buttons leave the editor's toolbar, and the tabs that showed one kind of file or the other are
  gone. While a long text hides the card, the line under the text says how many files the clip holds
  and how far uploads and transfers are, and takes the reader to the card.
- 87ed3ff: From 1024 px wide, the clip's settings move from the column beside the text into its
  header, and the text takes the page's full width: encryption and burn after read are buttons that
  show their state, read-only and write-only links sit in the menu beside Copy link, live sync's
  badge opens the devices, and Delete clip is under More. On phones the settings stay in their
  sheet. Whether this device keeps a clip's key is now set under Encryption.

### Patch Changes

- 8117687: The share menu's QR code shows the clip's link under it, centered, instead of squeezed into a
  narrow column beside it.
- 20c5cc5: The warning that a short clip name is easy to guess leaves once the clip is encrypted with a
  passphrase too, not only with a secret link, and its button reads Encrypt clip.

## 0.3.0

### Minor Changes

- 430b8c4: **Breaking** A new migration renames the database function that looks up a retried write's record
  (`find_applied_request` to `find_and_count_applied_request`), as it counts a reveal sent again.

  Update your host: run `pnpm db:migrate`, then deploy at once. Between the two, the server you run
  fails every write sent with an `Idempotency-Key` (a delete, a reveal, a link, a file, …) and
  `/api/health` answers 503.

- 6b7a75d: **Breaking** The API refuses with 400 a delete, a reveal, a change of a clip's expiry or lifetime,
  a rekey, a key slot added and a file registered when the request carries no `Idempotency-Key`
  header, as it already refused a link given or an entry sent without one: a copy sent again could
  otherwise commit twice. A save (`PUT /api/clip`) takes the header as before, optional. The page
  and the CLI send it on each of these writes, so only a client of your own that calls the API
  directly needs to send it.
- 40c831b: The clip page's header is one slim line. From a wide screen up it holds the clip's expiry, a
  button with the time left that opens the expiry's card, and Copy link with the QR code and the
  share sheet beside it. The panel beside the text keeps only the clip's settings, each on one line.
  Phones keep their bottom bar.
- 701451a: Send a file of any size straight to another device on a clip: Send directly, beside Attach,
  asks which device on the clip to send it to, and a file too large to attach offers it at once
  (or, where it can't go directly, says why).
  The device asked takes it or not, both people compare a six-digit code, and the file goes over a
  direct connection between the two browsers, saved to the receiver's Downloads as it arrives. Each
  device keeps a history of what it sent and took on the clip, until the clip goes. Nothing is stored, and neither device learns the other's IP address
  before both confirmed the code. It needs live sync, and isn't offered on a clip that burns after reading.

  Two devices on different networks connect only through a STUN server: set
  `NEXT_PUBLIC_STUN_URLS` (e.g. `stun:stun.cloudflare.com:3478`) and build again. Unset, a file goes
  directly only between devices on one network, which the page says.

- 846f8c4: The site installs as an app of its own window, and other apps can share text and files with it:
  on Android, it appears in the share sheet once installed, and what is shared opens in the home
  page's paste box. Nothing is sent until the clip is created.

  An app installed from your site before is a shortcut and takes no shares: installing it again
  does.

### Patch Changes

- 349e7b2: The `database_near_limit` warning says what the site does next: at 90% of `DATABASE_SIZE_LIMIT_MB`
  no new clip is made. The docs say what Supabase Free does past its 500 MB: it counts the daily
  average over the billing cycle and may answer 402 to every project of the organization, while
  read-only comes only at 95% of its 2 GB disk.
- aabfc16: On CopyPaste's own realtime server, a tab the browser put to sleep resumes live sync as soon as it
  is shown again, instead of a second or two later.

## 0.2.0

### Minor Changes

- e6d7790: **Breaking**: `DATABASE_SIZE_LIMIT_MB` and `FILE_STORAGE_LIMIT_MB` have no default now: unset, the
  site holds its database and its files to no size. They were 500 and 8000, so a site that relied on
  either, on Supabase Free or R2's free 10 GB, sets it. `DATABASE_SIZE_LIMIT_MB` now also stops new
  clips: once the database holds 90% of it, no more are made. Before, it only set when the
  cleanup warned.

  A site can also hold each client address to what it may store in a day, so one visitor can't
  fill the file store or the database with a few large uploads or clips, or by saving one clip over
  and over, and the daily cleanup warns as the site's files near their storage limit.

  It can also hold each address to what it is sent of clips' text in a day, and, with
  `SITE_DAILY_READS_MB`, all of them together, so a few visitors can't spend the month of egress your
  database's plan includes: past the site's cap no one opens a clip until the next day.

  Update your host:

  - Run `pnpm db:migrate` before you deploy. If the new server started first, restart it after.
  - Set `DATABASE_SIZE_LIMIT_MB` and `FILE_STORAGE_LIMIT_MB`, as above.
  - To hold each address to a daily budget: add these lines to the `limits` of
    `copypaste.config.ts`; pass `addressBudgets` on in `server/configured-config.ts`, beside
    `fileStorageLimitBytes`; set `CLIENT_ADDRESS_HEADER` to the header your reverse proxy writes
    each client's address in (`x-forwarded-for` on Vercel and behind Caddy); and set the amounts
    you want. Each amount holds no one until set, and one set without the header fails every
    request that stores or reads a clip, naming the header. With the lines left out, the site holds
    no address to anything, as before.

    ```ts
    clientAddressHeader: env("CLIENT_ADDRESS_HEADER"),
    addressDailyFilesMb: env("ADDRESS_DAILY_FILES_MB"),
    addressDailyClipsMb: env("ADDRESS_DAILY_CLIPS_MB"),
    addressDailyRewritesMb: env("ADDRESS_DAILY_REWRITES_MB"),
    addressDailyReadsMb: env("ADDRESS_DAILY_READS_MB"),
    siteDailyReadsMb: env("SITE_DAILY_READS_MB"),
    ```

    [Limits and abuse](https://github.com/lynstack/copypaste/blob/main/docs/limits.md#what-one-address-may-store-in-a-day)
    says which header to name and what each amount counts.

- 43e2a79: **Breaking**: `localeRewrites` and `GlobalErrorPage` now take the site's language, so a host that
  exists must pass it before it builds again.

  A site can speak Vietnamese first: `DEFAULT_LANGUAGE=vi` (read at build) is what a reader gets who
  hasn't picked a language and whose browser's the site doesn't speak, and puts the Vietnamese home
  page at `/`, the English one at `/?lang=en`. Unset, English as before.

  Update your host:

  - `copypaste.config.ts`: add `language: env("DEFAULT_LANGUAGE")` to `site`.
  - `next.config.ts`: pass it to the rewrites, `localeRewrites(mountedAt, config.defaultLocale())`.
  - `app/global-error.tsx`: pass `defaultLocale={config.defaultLocale()}` to `GlobalErrorPage`.
  - With Docker: `ARG DEFAULT_LANGUAGE` in the Dockerfile and `DEFAULT_LANGUAGE: ${DEFAULT_LANGUAGE:-}`
    in `compose.yml`'s build arguments.

- 090e145: **Breaking**: the proxy reads where files are from the settings alone. It no longer needs the file
  store's driver, nor `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, so a server that
  serves only the pages can run without them. It still needs the other `S3_*` settings and
  `STORAGE_DRIVER`, set as on the API's server
  ([File storage](https://github.com/lynstack/copypaste/blob/main/docs/file-storage.md)).

  Update your host, or its build fails:

  - In `server/configured-shell.ts`, replace `storage: drivers.storage` with
    `fileOrigins: config.fileOrigins`, and remove the import of `./drivers`.
  - In `server/configured-config.ts`, take `storage` from `serverDeps(config, drivers)` beside `db`,
    and add it to `api`.

  If your `configured-shell.ts` gave a store of your own, not one the settings choose, return the
  origins its `browserOrigins` named from `fileOrigins` instead: a store has no `browserOrigins` now.

  With one of those three settings missing on the API's server, the Content Security Policy still
  allows the store, so the proxy logs no `csp_config_error`. Uploads fail with a 500, logged as
  `api_error`, and `/api/health` responds 503.

- a78c0cb: A site can have its own color: `BRAND_COLOR_LIGHT` and `BRAND_COLOR_DARK` (read at build, in hex or
  OKLCH) replace the primary color of each theme, its buttons, links and focus ring, with white or
  near-black text on it, whichever reads best, on every page the password page included. Text in the
  color must read 4.5:1 on its theme's background, card and secondary surfaces and on its own light
  tints over them, and an OKLCH color must be one sRGB holds, or the build fails saying where, by how
  much and which way to move. Unset, the app's own colors.

  To use them in a host that exists, add
  `brand: { light: env("BRAND_COLOR_LIGHT"), dark: env("BRAND_COLOR_DARK") }` to `site` in
  `copypaste.config.ts`, and, with Docker, an `ARG` for each in the Dockerfile and a build argument for each in `compose.yml`.

- 0a2aa81: Delete clip is now the last row of the clip's settings. It opens like the rows above it, says the
  clip and its files are deleted right away and can't be brought back, then offers Cancel and Delete
  clip. Before, the question shared one line with its buttons, and in English ran past the panel.

- 5093707: A site can link its privacy policy and terms of use from every page's footer: `PRIVACY_POLICY_URL`
  and `TERMS_URL` (read at build), each an `https://` address or a path on the site such as
  `/privacy`. They sit before Report abuse, and on a phone on a line of their own below. Unset, no
  link, and the footer is as before.

  To use them in a host that exists, add
  `legal: { privacy: env("PRIVACY_POLICY_URL"), terms: env("TERMS_URL") }` to `site` in
  `copypaste.config.ts`, and, with Docker, an `ARG` for each in the Dockerfile and a build argument
  for each in `compose.yml`.

- 7696600: The server logs when a limit on an address or on the whole site refuses requests (`limit_refused`),
  and when a request that an address's amount holds has no address in the header
  `CLIENT_ADDRESS_HEADER` names (`client_address_unknown`), each at most once a minute. The realtime
  server's `realtime_stats` line counts the connections that held none (`realtime.connections_without_address`).

- a9d161f: The realtime server can hold each client address to a number of connections and to what it sends
  in a day, and itself to what it sends in all, so a script can't run up its host's bandwidth bill.
  Past a limit, a page says live sync is paused and when it starts again, still saves, and offers
  Check for changes; `copypaste watch` says so and checks every few seconds.

  A server without these settings holds no one to them, as before. To set them, update the realtime
  server's image and give it `CLIENT_ADDRESS_HEADER`, `REALTIME_ADDRESS_MAX_CONNECTIONS`,
  `REALTIME_ADDRESS_DAILY_MB` and `REALTIME_DAILY_MB` (docs/limits.md, "What live sync may send
  in a day"). Update the app first: an older page shows live sync off, without the reason.

- f0bc4f4: On Supabase, the database gives the room of expired and replaced clips back to the disk every
  night, so a site that stopped making clips at `DATABASE_SIZE_LIMIT_MB` makes them again once its
  clips expire. Requests wait while it runs, for seconds, at 20:32 UTC:
  [Operations](https://github.com/lynstack/copypaste/blob/main/docs/operations.md#nightly-vacuum)
  says how to move it, and what to run on a Postgres without `pg_cron`.

  Run `pnpm db:migrate` to schedule it.

- f17f44d: The footer is one line: the site's name, Report abuse where the site sets `ABUSE_CONTACT_EMAIL`,
  and the release. Report abuse opens a panel (a sheet on a phone) with the address to copy and a
  mail to it, saying to send the clip's name rather than its link. The footer's sentence on expiry
  and links is gone: the home page and the clip page say both where they apply.

- 4cb8550: Every page's footer shows the release the site's code is at, such as `v0.1.0`, and
  `GET /api/version` names it as `release`, beside the deployment.

- 0132a97: A site can show its own mark and install icons. `createRootLayout` takes `logo` (an `<svg>` or
  `<img>`), which the header and footer show before the site's name in place of CopyPaste's. An
  installed app shows the host's `icon-192.png`, `icon-512.png` and `icon-maskable-512.png` when
  `public/` holds them (below the base path, if any); without them, the app's own, as before.

  Nothing to change in a host that keeps CopyPaste's mark.

- 5b0cd52: A site can name itself: `SITE_NAME` (read at build, at most 40 characters) replaces CopyPaste in the
  header and footer, every tab's title, link previews and the installed app. Unset, the site is still
  called CopyPaste.

  To use it in a host that exists, add `name: env("SITE_NAME")` to `site` in `copypaste.config.ts`,
  and, if you build with Docker, `ARG SITE_NAME` before `ARG SITE_URL` in the Dockerfile
  and `SITE_NAME: ${SITE_NAME:-}` in `compose.yml`'s build arguments.

- a1011ca: `CLIP_MAX_TEXT_KB` now also caps the editing history a clip keeps beside its text, at four times
  the limit, from 256 KB to 2 MB. On a site that lowered it, one clip could still take 2 MB of
  history, stored and sent with each load. The default site keeps 2 MB, as before.

  A site that set it below 512: once you deploy, a page open since before, or an older `copypaste`,
  can't save a clip whose history is past the new cap, and that page doesn't say so. Copy what it
  holds, then reload it, and update `copypaste`.

### Patch Changes

- 12de717: The cleanup reads the file store's answer to a batch delete in time linear in its length: an
  answer with many unclosed `<Error>`, `<Key>` or `<Code>` tags could take seconds to read.
- 9a55604: Text the site refused for lack of room, or past a network's day, now stays marked "Not saved" under
  the editor, with Retry. Before, only a notice that closes said so: a clip that existed then showed
  nothing, and a new one said to type to create it.
- 0524fae: The server reads an error's stack for its log in time linear in its length: a stack built with
  many `@` or `: ` could take seconds to log.

## 0.1.0

### Minor Changes

- First release: a temporary online clipboard to mount in a Next.js app. Clips sync live between
  devices, expire on their own, can burn after one read, hold files, and can be encrypted end to
  end in the browser. A clip can be shared by its own link, a secret link, a read-only link or a
  write-only link.

  [Embedding](https://github.com/lynstack/copypaste/blob/main/docs/embedding.md) walks through
  adding it to an app; `npm create @lynstack/copypaste@latest` writes a new site on it.
