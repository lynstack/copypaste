# @lynstack/create-copypaste

Writes a site of your own that runs [CopyPaste](https://github.com/lynstack/copypaste), a
temporary online clipboard: a Next.js project that installs
[`@lynstack/copypaste`](https://github.com/lynstack/copypaste/blob/main/packages/copypaste/README.md),
with the drivers and deployment files for the choices you make.

## Use

Requires Node 26.

```sh
npm create @lynstack/copypaste@latest      # or: pnpm create @lynstack/copypaste@latest
```

It asks for a folder, then one question per choice. A flag answers its question ahead of time
(after `--` with npm), and `--yes` takes the first choice of every question left:

| Flag                | Question                          | Choices                                  |
| ------------------- | --------------------------------- | ---------------------------------------- |
| `--runtime`         | Where the site runs               | `vercel`, `node`                         |
| `--db`              | How it reaches its database       | `postgrest`, `postgres`                  |
| `--storage`         | Where attached files live         | `s3`, `none`                             |
| `--realtime`        | What carries live sync            | `supabase`, `copypaste`, `none`          |
| `--package-manager` | Which package manager installs it | `npm`, `pnpm` (the one running it first) |

```sh
npm create @lynstack/copypaste@latest my-site -- --runtime node --db postgres --yes
```

[Hosts](https://github.com/lynstack/copypaste/blob/main/docs/architecture/hosts.md) explains each
choice. The folder must be new or empty. The project installs the published package at the
generator's version; `--copypaste <specifier>` names another, such as a packed tarball's `file:`
path.

Then, in the folder it wrote:

```sh
npm install
cp .env.example .env.local   # then fill it in
npm run db:migrate
npm run dev
```

The project's README has every step, and how to deploy it.

Once written, the project's files are yours: nothing writes them again. An upgrade raises
`@lynstack/copypaste`.

## In this repository

The generator's templates, the reference host it writes (`apps/host-next`) and the combinations
it is tested on are described in
[Development](https://github.com/lynstack/copypaste/blob/main/docs/development.md#the-generated-host)
and in [Hosts](https://github.com/lynstack/copypaste/blob/main/docs/architecture/hosts.md#a-host-is-generated).
The published package holds the CLI alone (`dist/create-copypaste.mjs`) and the templates.
