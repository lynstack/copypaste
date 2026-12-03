# CopyPaste

A temporary online clipboard. Paste text or files under any name, open its link on another
device, and it is there. Clips sync live, expire on their own, can burn after one read, and can
be encrypted end to end in the browser.

## Features

- **Clips under any name.** Open `/clip#<any-name>` to start a clip, or let the home page pick
  a memorable name. The name travels in the link's fragment, so no page request sends it.
- **Live sync.** Every open device sees changes as they are typed, with each device's caret,
  who is typing, and which device created the clip. Edits made at the same time merge (a CRDT),
  so no one's text is lost.
- **Expiry.** A clip lasts 15 minutes by default. Anyone with the link can add time; its creator
  can pick a new lifetime, or keep it for as long as it is in use.
- **Burn after read.** The clip is deleted the first time someone clicks "Reveal clip". Link
  previews never open it.
- **End-to-end encryption.** AES-256-GCM in the browser, under a passphrase or as a secret link
  (`/clip#<name>.k1<key>`, the key never sent to the server). The server stores only ciphertext:
  text, file names and file contents.
- **Read-only links.** A clip's creator gives a link (`/clip#.r1<secret>`) that opens the clip
  read-only and live, never naming it; the creator can give a new one or turn it off, and give
  several at once where the site allows (`CLIP_MAX_LINKS_PER_KIND`). On an encrypted clip the
  link (`/clip#.r1<secret>.e1`) opens its text and files, never its key: its holder can't write,
  and reads nothing a server hands it as unencrypted. A change of the clip's
  encryption gives each link a new one, cutting off the old. The CLI's `get` reads a clip by its
  read-only link too.
- **Write-only links.** A clip's creator gives a link (`/clip#.w1<secret>`) that opens a page to
  send text into the clip by, showing nothing of the clip and never naming it. What is sent
  joins the clip's text, a paragraph of its own, on a device that opened the clip; into an
  encrypted clip it is sealed so that only the clip's key opens it, and only as what one of its
  links' holders sent, never the server; its link (`/clip#.w1<secret>.e1`) sends nothing
  unsealed. `copypaste send <link>` sends by one too.
- **Files.** Attach files by pasting, dropping or picking them; images, PDFs and text preview
  in the browser. Each file is deleted 48 hours after it is attached, even in a clip that lasts
  longer.
- **Formatted text.** Markdown shows formatted as you type; a raw view shows every character.
- **QR code** to open a clip on a phone.
- **Optional site password** that locks the whole site.
- **English and Vietnamese**, light and dark themes.
- **A CLI** for scripts and coding agents: [`@lynstack/copypaste-cli`](packages/cli/README.md).

## Quick start

You need Node 26 (see `.nvmrc`), pnpm and Docker.

```sh
pnpm install
pnpm stack:up supabase                              # Postgres, Realtime and Storage in Docker
pnpm stack:env supabase > apps/host-next/.env.local       # settings for that stack
pnpm dev                                            # http://localhost:27100
```

`pnpm stack:down supabase` stops the stack. [Development](docs/development.md) covers the rest:
tests, the other local stack, and how the code is organized.

## Deploy

Start a site of your own with `pnpm create @lynstack/copypaste` (or
`npm create @lynstack/copypaste`): it asks where it runs and what it uses, and writes the
project, which installs the published package. Then follow its README, or one of:

| Option                                      | Runs on                                                          |
| ------------------------------------------- | ---------------------------------------------------------------- |
| [Vercel](docs/deploy/vercel.md)             | Vercel, a Supabase project, and Cloudflare R2 or S3              |
| [Node server](docs/deploy/node-server.md)   | One container anywhere, with Supabase or any Postgres, and S3/R2 |
| [Self-hosting](docs/deploy/self-hosting.md) | One server with Docker Compose. No third-party service           |

## Documentation

Everything is in [docs/](docs/README.md): [configuration](docs/configuration.md),
[database](docs/database.md), [file storage](docs/file-storage.md),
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
