# Documentation

## Run it

- Start a site of your own: `pnpm create @lynstack/copypaste` writes the project
  ([Hosts](architecture/hosts.md#a-host-is-generated)).
- Deploy: [Vercel](deploy/vercel.md), [Node server](deploy/node-server.md), or
  [self-hosting](deploy/self-hosting.md) on one server.
- [Run the realtime server](deploy/realtime-server.md): live sync without Supabase's Realtime.
- [Configuration](configuration.md): every setting, its default and its bounds.
- [Database](database.md): the two database drivers and the migrations.
- [File storage](file-storage.md): where attached files live, and how to add a store.
- [Limits and abuse](limits.md): what to set before you open a site, the rate limit, and what one
  address and the whole site may spend.
- [Operations](operations.md): cleanup, logs, traces, health, analytics and new versions.
- [Embedding](embedding.md): mount CopyPaste in your own Next.js app.

## Work on it

- [A first change](first-change.md): what to read first, one save followed through the code, and
  where each kind of change starts.
- [Development](development.md): local setup, commands, tests and how the code is organized.
- [Design cases](design-cases.md): the clip kinds, state changes and events every design handles.
- [Conventions](conventions.md): how code, comments, names, files and logs are written.
- [Interface](interface.md): words, the checklist every screen meets, components and styling.
- [Releasing](releasing.md): changelogs, versions, and how the packages and the realtime image
  are published.
- [CONTRIBUTING.md](../CONTRIBUTING.md): how to propose a change.

## How it works

- [Overview](architecture/overview.md): the parts, the terms, the principles that hold everywhere,
  and a clip's life.
- [Hosts](architecture/hosts.md): the axes a host is chosen on, and how drivers are named.
- [Security](architecture/security.md): what keeps a clip private, who may do what, burn after
  read, the site password and the known gaps.
- [Encryption](architecture/encryption.md): keys, passphrases and secret links, and what the
  server sees.
- [Links](architecture/links.md): read-only and write-only links, and what their holders can do.
- [API routes](architecture/api.md): what every route does the same way.
- [Concurrency](architecture/concurrency.md): how writes from many devices stay consistent.
- [Live sync](architecture/live-sync.md): channels, presence and the device limit.
- [Saving](architecture/saving.md): autosave, retries, and keeping unsaved text.
- [Editor](architecture/editor.md): the Markdown editor.
- [The clip page](architecture/clip-page.md): what a tab holds, its outbox, and its test doubles.
- [Direct transfer](architecture/direct-transfer.md): a file sent straight to another device on the
  clip, the code both people compare, and what it reveals.
