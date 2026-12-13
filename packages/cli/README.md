# @lynstack/copypaste-cli

Read and write [CopyPaste](https://github.com/lynstack/copypaste) clips from a terminal: text,
files, end-to-end encryption, burn-after-read, and a live watch.

Built for AI agents and scripts first. With `--json`, every result is one JSON object; every kind
of failure has its own exit code; and nothing is ever asked when there is no terminal.

## Install

Requires Node 22.12 or later. The CLI runs as `copypaste`, or `cpst` for short.

```sh
npm install --global @lynstack/copypaste-cli
copypaste config set server https://copy.example   # your CopyPaste site, kept for every run
```

## Quick start

```sh
echo "hello" | copypaste put                  # new clip under a random name; prints its link
copypaste put my-notes notes.md               # put a file's text in the clip "my-notes"
copypaste get https://copy.example/clip#my-notes   # a link names the site too
copypaste get 'https://copy.example/clip#.r1<secret>'   # a read-only link: its text, never its name
copypaste put --secret-link < notes.md        # encrypted; prints its link, which carries the key
copypaste append my-notes - < more.txt        # add standard input at the end
copypaste upload my-notes report.pdf          # attach files
copypaste download my-notes -o ./saved        # save its files
copypaste watch my-notes                      # print its text on every change, until Ctrl-C
copypaste rm my-notes --yes                   # delete it for everyone
copypaste put --paste --copy --qr             # the clipboard into a new clip; its link copied, and as a QR code
copypaste get my-notes --copy                 # its text onto the clipboard too
copypaste open my-notes                       # its page in the browser
```

The CLI reads and writes clips exactly as the web page does (encrypted and merged the same way),
so a page open on a clip shows what the CLI writes at once, and the CLI sees what the page types.

## For agents and scripts

- Use `--json` and check the exit code.
- Without a terminal, nothing is ever asked. `--no-input` makes that true at a terminal too.
- Anything that deletes needs explicit consent: `--reveal` to open a burn-after-read clip, `--yes`
  for `rm`. Without it, the command exits with code 5.
- A change the site doesn't answer exits 7 and may still have committed: read the clip before
  running an `append` again ([Edge cases](#edge-cases)).

## Commands

| Command                      | What it does                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| `get <clip>`                 | Writes the clip's text to standard output (and saves a burn-after-read one's files).     |
| `put [clip] [file]`          | Replaces the clip's text with a file, or standard input. No name: a new random one.      |
| `append <clip> [file]`       | Adds text at the end of the clip.                                                        |
| `send <link> [file]`         | Sends text into a clip by a write-only link of it, reading nothing of the clip.          |
| `rm <clip>`                  | Deletes the clip for everyone. A burn-after-read clip only from the device that made it. |
| `files <clip>`               | Lists its files: name, a tab, and size in bytes, one per line.                           |
| `upload <clip> <files...>`   | Attaches files, as many and as large as the site allows.                                 |
| `download <clip> [names...]` | Saves its files (all by default; a burn-after-read one's text too).                      |
| `watch <clip>`               | Writes its text each time it changes, waiting for a clip; live, else every 5 s.          |
| `open <clip>`                | Opens the clip's page in the browser.                                                    |
| `completion <shell>`         | Writes the script that completes commands in `bash`, `zsh` or `fish`.                    |
| `config [list]`              | Shows the settings that are set, as `key=value` lines.                                   |
| `config get <key>`           | Shows a setting's value; nothing when it isn't set.                                      |
| `config set <key> <value>`   | Sets a setting. The one setting so far: `server`, the default site.                      |
| `config unset <key>`         | Unsets a setting.                                                                        |

`<clip>` is a clip's name (lowercase letters, digits and dashes) or one of its links:

| What you pass                               | Commands that take it | What the command can do                                                                                  |
| ------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------- |
| A name, the clip's address or a secret link | All                   | Everything the device may do to the clip                                                                 |
| A read-only link (`/clip#.r1<secret>`)      | `get` alone           | Read the clip, never learning its name; an encrypted one opens with the link's key, asking no passphrase |
| A write-only link (`/clip#.w1<secret>`)     | `send` alone          | Send text into the clip, which its devices merge; it reads nothing of the clip                           |

An encrypted clip's read-only or write-only link ends in `.e1`: by one, `get` writes nothing a
site hands it as unencrypted, and `send` sends nothing unsealed.

### Options

| Option                  | Applies to                | Meaning                                                                          |
| ----------------------- | ------------------------- | -------------------------------------------------------------------------------- |
| `-s, --server <url>`    | all                       | The site. Default: the clip's link, `COPYPASTE_URL`, or the `server` setting.    |
| `--json`                | all                       | Write results and failures as JSON.                                              |
| `--no-input`            | all                       | Ask nothing, even at a terminal.                                                 |
| `-V, --version`         |                           | Print the CLI's version.                                                         |
| `--reveal`              | `get`, `download`         | Open a burn-after-read clip without asking. **This deletes it.**                 |
| `-y, --yes`             | `rm`                      | Delete without asking.                                                           |
| `-o, --output <folder>` | `get`, `download`         | Where to save files, made when missing. Default: the current folder.             |
| `-f, --force`           | `get`, `download`         | Overwrite files that already exist.                                              |
| `--encrypt`             | `put`, `append`, `upload` | Encrypt a new clip with a passphrase.                                            |
| `--secret-link`         | `put`, `append`, `upload` | Encrypt a new clip with a key its printed link carries, after `.k1`.             |
| `--burn`                | `put`, `append`, `upload` | Make a new clip burn after reading.                                              |
| `--expires <lifetime>`  | `put`, `append`, `upload` | How long a new clip lasts: `15m`, `1h`, `7d`, … or `in-use`, as the site offers. |
| `--copy`                | `put`, `append`, `upload` | Copy the clip's link to the clipboard.                                           |
| `--qr`                  | `put`, `append`, `upload` | Draw the link as a QR code on standard error, to open it on a phone.             |
| `--paste`               | `put`, `append`           | Take the text from the clipboard, in place of a file or standard input.          |
| `--copy`                | `get`                     | Copy the clip's text to the clipboard too.                                       |

`put` and `append` take UTF-8 text. Input that isn't (a binary file, or text holding a NUL) is
refused before anything is sent (exit 2, code `notText`): attach it with `upload` instead.

`put`, `append` and `upload` create the clip if the name is free. `--encrypt`, `--secret-link`,
`--burn` and `--expires` apply only then; they change nothing on a clip that already exists.

A secret link (`https://copy.example/clip#my-notes.k1<key>`) carries the clip's key after its
name: give the whole link to `get`, `put` and the others, and no passphrase is asked. A link that
carries a key opens the clip by that key alone; one without opens it by its passphrase, and
doesn't open a clip made with a secret link and no passphrase. The key is never sent to the site,
but a shell's history keeps the link like any argument.

An encrypted clip's key never leaves the device: the passphrase or the link's key unlocks it
here ([Security](https://github.com/lynstack/copypaste/blob/main/docs/architecture/security.md)).

## Output and exit codes

With `--json`, each command writes one JSON object to standard output:

| Command                      | Output                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| `get`                        | `{ slug, url, text, encrypted, burnAfterRead, expiresAt, burned, files, saved }`         |
| `put`, `append`              | `{ slug, url, created }`                                                                 |
| `upload`                     | `{ slug, url, attached, created }`, or no `created` beside a failure after one attached  |
| `files`                      | `{ slug, files: [{ name, mime, size }] }`                                                |
| `download`                   | `{ slug, saved }`, or `get`'s object for a burn-after-read clip it revealed              |
| `rm`                         | `{ slug, deleted }`                                                                      |
| `watch`                      | One line per version, `{ slug, version, createdAt, text }`, or `{ slug, deleted: true }` |
| `open`                       | `{ slug, url }`                                                                          |
| `config list`                | The settings that are set, such as `{ server }`                                          |
| `config get`, `set`, `unset` | `{ key, value }`, `value` null when unset                                                |

In `get`'s object, `slug` is null for a clip read by a read-only link, `files` lists
`{ name, mime, size }` of each file, `burned` says whether showing the clip deleted it
(burn-after-read), and `saved` lists the paths its files were saved to then (empty otherwise).

A failure writes `{"error":{"kind","code","message"}}` to standard error with `--json`, and
`copypaste: <message>` without. `code` is more precise than `kind`: the site's refusal code when
the site refused (`REFUSALS` in `@copypaste/core`, such as `nameTaken` or `tooLarge`),
commander's code for a malformed command (`commander.missingArgument`), and otherwise one of
these:

| `code`          | Meaning                                                                            |
| --------------- | ---------------------------------------------------------------------------------- |
| `failed`        | Anything else.                                                                     |
| `usage`         | A command, name, link, file or site URL it can't use.                              |
| `passphrase`    | The passphrase, or the key a secret link carries, is missing or wrong.             |
| `confirm`       | Nothing confirmed a command that deletes something.                                |
| `cancelled`     | Stopped with Ctrl-C.                                                               |
| `offline`       | No answer came from the site.                                                      |
| `timedOut`      | No answer came from the site in time.                                              |
| `serverError`   | The site failed (a 5xx status).                                                    |
| `rateLimited`   | The site is getting too many requests (429).                                       |
| `refused`       | The site refused it without naming why.                                            |
| `unreadable`    | The site's answer isn't one this CLI can read: update it.                          |
| `storage`       | The file store refused an upload.                                                  |
| `notASite`      | No CopyPaste site answered at that URL.                                            |
| `sealed`        | The clip burns after reading: showing it needs --reveal.                           |
| `notText`       | The input isn't text a clip can hold.                                              |
| `mayHaveLanded` | An append may have landed before the clip changed: read it before appending again. |

| Exit code | `kind`       | Meaning                                                                                     |
| --------- | ------------ | ------------------------------------------------------------------------------------------- |
| 0         |              | Done.                                                                                       |
| 1         | `failed`     | Anything else.                                                                              |
| 2         | `usage`      | A command, name, link, file or site URL it can't use (`notASite`: no CopyPaste site there). |
| 3         | `notFound`   | No clip or file by that name: expired, deleted or never made.                               |
| 4         | `passphrase` | The clip is encrypted, and its passphrase or the key its link carries is missing or wrong.  |
| 5         | `confirm`    | The command deletes something, and nothing confirmed it (`--reveal`, `--yes`).              |
| 6         | `refused`    | The site refused, or would (a file too large, a sealed clip); `code` says why.              |
| 7         | `offline`    | The site didn't answer, or failed. Try again later.                                         |
| 130       | `cancelled`  | Stopped with Ctrl-C.                                                                        |
| 143       |              | Stopped by SIGTERM.                                                                         |

`watch` stops itself at Ctrl-C or SIGTERM and exits 0.

### Completion

Load the script for your shell in its startup file:

```sh
source <(copypaste completion bash)    # ~/.bashrc
source <(copypaste completion zsh)     # ~/.zshrc
copypaste completion fish | source     # ~/.config/fish/config.fish
```

## Configuration

| Variable                  | Meaning                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `COPYPASTE_URL`           | The site, unless `--server` or a clip's link names it. Over the `server` setting.                                                                      |
| `COPYPASTE_PASSPHRASE`    | An encrypted clip's passphrase. Asked at a terminal otherwise.                                                                                         |
| `COPYPASTE_SITE_PASSWORD` | The password of the default site (`COPYPASTE_URL`, else `server`), when it is locked by one (`SITE_PASSWORD`). Sent to no other site. Asked otherwise. |
| `XDG_CONFIG_HOME`         | Where the CLI keeps its files. Default: `~/.config` (it uses `copypaste/` inside).                                                                     |

The passphrase and the site password have no command-line option on purpose: they would end up
in your shell history and the process list.

`--encrypt` takes any passphrase. When the one a clip was made with is under 15 characters, it
says so on standard error:
anyone who has the clip's name can try passphrases against it offline, and a short one is found.

The site a bare clip name is on is, first to last: `--server`, the clip's link,
`COPYPASTE_URL`, then the `server` setting (`copypaste config set server <url>`), which
`config.json` in the config folder keeps.

In its config folder, `owner-tokens/` keeps the owner token of each clip made on this device,
which lets the device delete or change what only a clip's creator may: a file per token, readable
by your user only, named by a hash of the site and clip name, never the name itself.
`site-passes/` keeps, for each site locked by a password, the pass the site traded for it
(valid 30 days, or until the password changes), never the password: a file per site, readable by
your user only.

### A site locked by a password

The first command on a locked site exits 6 with code `siteLocked`, unless it has the password:
`COPYPASTE_SITE_PASSWORD` when the site is the default one (`COPYPASTE_URL`, else the `server`
setting), or typed at a terminal
when asked, the question naming the site. The variable is never sent to a site a link or `--server`
names instead, which could be anyone's. The CLI trades it for a pass
(`POST /api/site-unlock`), keeps the pass, and sends it on each later call, so later commands need
no password until the pass expires. A wrong password exits 6 with code `sitePasswordWrong`.

## Limitations

- Messages are in English only.
- The clipboard is reached through the platform's own tool: `pbcopy` and `pbpaste` on macOS,
  PowerShell on Windows, and `wl-copy`/`wl-paste` (Wayland), `xclip` or `xsel` on Linux, one of
  which must be installed. `open` uses `open`, `rundll32` or `xdg-open`.

## Edge cases

- Revealing a burn-after-read clip deletes it and its files, so `get --reveal` and
  `download --reveal` both give out all of it: the text on standard output, and every file saved
  into `--output` (beside a file of the same name, as `name (1).txt`, unless `--force`). The folder
  is made, and checked, before the reveal. A file that can't be saved is named on standard error,
  the rest are still saved, and the command exits 1. With `--json`, the result says `burned` and
  lists `saved`.
- A change the site doesn't respond to, or fails or is too busy to take, is retried unchanged for
  up to 2 minutes, saying why on standard error each time, such as "The site didn't answer. Trying
  again…"; the site carries it out once. Then
  the command exits 7, and the change may still have committed: read the clip before running
  an `append` again, which would add its text a second time. An `append` also exits 7 (code
  `mayHaveLanded`) when a copy of it was retried after the site didn't answer or had a problem
  (not after it only got too many requests), and then nothing tells whether its text
  committed: the clip was re-keyed or rebuilt since, or kept changing past its last try.
- On a terminal, a clip's text shows each control character but line breaks and tabs as `?`, so
  no escape sequence in it reaches the terminal. Into a pipe or a file it is written as it is.
- `--copy` runs once the result is written: a clipboard that fails ends the command with its exit
  code, the link or text already on standard output.
- `files` and `watch` never reveal: on a burn-after-read clip each exits 6 (`sealed`), deleting
  nothing.
- For an encrypted burn-after-read clip, the passphrase or the key its link carries unlocks the
  clip's key first, so a wrong one reveals nothing (exit 4); only once unlocked does the site say
  the clip burns after reading, and the CLI ask to reveal it. The reveal proves that key. If
  its creator changes its key meanwhile, the reveal deletes nothing: the CLI loads the clip again
  and unlocks its new key with the same passphrase, up to 3 times, then exits 6 (`keyRequired`).
  If the name holds another clip by then, it exits 6 (`replaced`), revealing nothing.
