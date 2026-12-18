# CopyPaste

[![CI](https://github.com/lynstack/copypaste/actions/workflows/ci.yml/badge.svg)](https://github.com/lynstack/copypaste/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@lynstack/copypaste)](https://www.npmjs.com/package/@lynstack/copypaste)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D26-brightgreen)](.nvmrc)

A temporary online clipboard that devices and people share live. Open `/clip#<any-name>`, paste
text or files, and every device on that link sees them as they are typed. Clips expire on their
own, can burn after one read, and can be encrypted end to end in the browser. No account.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/clip-dark.png">
    <img src="docs/images/clip-light.png" alt="A clip open on two devices: formatted text, a checklist and code, two attached files, and the other device's typing notice">
  </picture>
</p>

<table>
  <tr>
    <td align="center" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/share-dark.png"><img src="docs/images/share-light.png" width="400" alt="The share menu, showing the clip's QR code to open it on another device"></picture></td>
    <td align="center" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/locked-dark.png"><img src="docs/images/locked-light.png" width="400" alt="An encrypted clip on another device, asking for its passphrase"></picture></td>
  </tr>
  <tr>
    <td align="center">Scan the clip's QR code to open it on another device</td>
    <td align="center">An encrypted clip opens only with its passphrase</td>
  </tr>
  <tr>
    <td align="center" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/sealed-dark.png"><img src="docs/images/sealed-light.png" width="400" alt="A burn-after-read clip, waiting to be revealed once"></picture></td>
    <td align="center" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-settings-dark.png"><img src="docs/images/phone-settings-light.png" width="200" alt="A clip's settings on a phone: expiry, encryption, burn after read, links"></picture></td>
  </tr>
  <tr>
    <td align="center">A burn-after-read clip opens exactly once</td>
    <td align="center">Every setting on a phone</td>
  </tr>
</table>

<p align="center"><a href="docs/images">More screenshots</a>: the home page and a clip on a phone, in light and dark.</p>

## What sets it apart

- **A clip is a page everyone edits, not a paste someone uploaded.** A pastebin stores a
  finished text under a link it picks. Here the name is yours to pick, and every device on it
  edits the same text at once, merged so no one's text is lost.
- **A clip's links decide what their holders can do.** Whoever has its own link has the clip, a
  secret link also carries its key, a read-only link shows it live, and a write-only link sends
  text in and shows nothing. The last two don't reveal the clip's name.
- **The server learns as little as it can.** A clip's name stays out of every request's path and
  every log, an encrypted clip reaches the server only as ciphertext, file names included, and
  nothing is stored for good.
- **It runs where you choose.** As a site of your own, with no third-party service if you want
  none, or mounted inside a Next.js app you already have ([Embedding](docs/embedding.md)).

## Three ways in

- **Run a site of your own.** `npm create @lynstack/copypaste@latest` asks where the site runs
  and what it uses, and writes the project ([Deploy](#deploy)). It needs Node 26.
- **Use one from a terminal.** [`@lynstack/copypaste-cli`](packages/cli/README.md) reads and
  writes clips for scripts and coding agents.
- **Work on the code.** [Run it from source](#run-it-from-source).

## Features

- **Clips under any name.** Open `/clip#<any-name>` to start a clip, or let the home page pick
  a memorable name. The name travels in the link's fragment, so no page request sends it.
- **Live sync.** Every open device sees changes as they are typed, with each device's caret and
  who is typing. Edits made at the same time merge, so no one's text is lost.
- **Expiry.** A clip lasts 15 minutes by default. Anyone with the link can add time; its creator
  can pick a new lifetime, or keep it for as long as it is in use.
- **Burn after read.** The clip is deleted the first time someone clicks "Reveal clip". Link
  previews never open it.
- **End-to-end encryption.** AES-256-GCM in the browser, under a passphrase or a secret link
  whose key is never sent to the server. The server stores only ciphertext: text, file names
  and file contents.
- **Read-only links.** The creator shares a link that shows the clip live and can't change it.
  The link doesn't reveal the clip's name, and the creator can turn it off.
- **Write-only links.** The creator shares a link that only sends text into the clip. Its
  holder sees nothing of the clip, not even its name.
- **Files.** Attach files by pasting, dropping or picking them; images, PDFs and text preview
  in the browser. Each file is deleted 48 hours after it is attached. A site takes files once
  it has a file store ([File storage](docs/file-storage.md)).
- **Formatted text.** Markdown shows formatted as you type; Source mode shows every character.
- **QR code** to open a clip on a phone.
- **Share from other apps.** Installed on Android, the site is in the share sheet: what you share
  opens in the home page's paste box, ready to become a clip.
- **Optional site password** that locks the whole site.
- **English and Vietnamese**, light and dark themes.

[Security](docs/architecture/security.md) says exactly what each kind of link and the server can
and cannot read.

## Deploy

Start a site of your own with `npm create @lynstack/copypaste@latest` (or
`pnpm create @lynstack/copypaste`). It writes a project that installs the published package.
Then follow the project's README, or one of:

| Option                                      | Runs on                                                          |
| ------------------------------------------- | ---------------------------------------------------------------- |
| [Vercel](docs/deploy/vercel.md)             | Vercel, a Supabase project, and Cloudflare R2 or S3              |
| [Node server](docs/deploy/node-server.md)   | One container anywhere, with Supabase or any Postgres, and S3/R2 |
| [Self-hosting](docs/deploy/self-hosting.md) | One server with Docker Compose. No third-party service           |

## Run it from source

You need Node 26 (see `.nvmrc`), pnpm and Docker.

```sh
git clone https://github.com/lynstack/copypaste.git && cd copypaste
pnpm install
pnpm stack:up supabase                              # Postgres, Realtime and Storage in Docker
pnpm stack:env supabase > apps/host-next/.env.local       # settings for that stack
pnpm dev                                            # http://localhost:27100
```

`pnpm stack:down supabase` stops the stack. [Development](docs/development.md) covers the rest:
tests, the other local stack, and how the code is organized.

## Documentation

Everything is in [docs/](docs/README.md): [configuration](docs/configuration.md),
[database](docs/database.md), [file storage](docs/file-storage.md), [limits and abuse](docs/limits.md),
[operations](docs/operations.md), [embedding in another Next.js app](docs/embedding.md), and
[how it works](docs/architecture/overview.md), [security](docs/architecture/security.md)
included.

## Packages

| Package                                                                    | What it is                                                                                                                |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [`@lynstack/copypaste`](packages/copypaste/README.md)                      | The app, to mount in your own Next.js app ([Embedding](docs/embedding.md))                                                |
| [`@lynstack/copypaste-cli`](packages/cli/README.md)                        | Clips from a terminal, for scripts and coding agents                                                                      |
| [`@lynstack/create-copypaste`](packages/create-copypaste/README.md)        | Writes a site of your own: `pnpm create @lynstack/copypaste`                                                              |
| [`ghcr.io/lynstack/copypaste-realtime-node`](apps/realtime-node/README.md) | The live-sync server's image, for running without Supabase, tagged with the version of `@lynstack/copypaste` it goes with |

The first three are published to npm, the image to GitHub's container registry. This repository
also holds the reference host that runs them: `apps/host-next`, the Next.js site, and
`apps/realtime-node`, the live-sync server the image is built from.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately, as
[SECURITY.md](SECURITY.md) explains. This project follows a [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
