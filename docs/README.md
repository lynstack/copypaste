# Documentation

## Run it

- Start a site of your own: `pnpm create @lynstack/copypaste` writes the project
  ([Hosts](architecture/hosts.md#a-host-is-generated)).
- [Configuration](configuration.md): every setting, and the limits clips are held to.
- Deploy: [Vercel](deploy/vercel.md), [Node server](deploy/node-server.md), or
  [self-hosting](deploy/self-hosting.md) on one server.
- [Database](database.md): the two database drivers and the migrations.
- [File storage](file-storage.md): where attached files live, and how to add a store.
- [Operations](operations.md): cleanup, logs, rate limiting, analytics and new versions.
- [Embedding](embedding.md): mount CopyPaste in your own Next.js app.

## Work on it

- [Development](development.md): local setup, commands, tests and how the code is organized.
- [CONTRIBUTING.md](../CONTRIBUTING.md): how to propose a change.
- [AGENTS.md](../AGENTS.md): the rules the code follows, for people and coding agents.

## How it works

- [Overview](architecture/overview.md): the parts and how a request flows through them.
- [Hosts](architecture/hosts.md): the axes a host is chosen on, and how drivers are named.
- [Security](architecture/security.md): who may do what, encryption, and what the server sees.
- [Concurrency](architecture/concurrency.md): how writes from many devices stay consistent.
- [Live sync](architecture/live-sync.md): channels, presence and the device limit.
- [Saving](architecture/saving.md): autosave, retries, and keeping unsaved words.
- [Editor](architecture/editor.md): the Markdown editor.
