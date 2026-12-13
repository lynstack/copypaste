# File storage

This page is for an operator giving a site its file store, and for a developer adding a store's
driver. It says how files travel, how to set up each store, how to check one, and what a driver
must guarantee.

Attached files live in an object store. The app talks to one interface, `StorageDriver`
(`@copypaste/storage`), and each driver speaks one store API, named by `STORAGE_DRIVER`. Today
there is one, `s3`, which Cloudflare R2, AWS S3, Supabase Storage, SeaweedFS and most other
stores speak: each store is a set of values for its settings, listed below. A site takes files
only by naming its store's driver: unset, or `none`, it is
[a site without files](#a-site-without-files).

| `STORAGE_DRIVER` | API                | Settings                                                                                                                             |
| ---------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `s3`             | Amazon S3's, SigV4 | `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, optional `S3_FORCE_PATH_STYLE`, `S3_PUBLIC_URL` |

The browser never holds a credential: it reaches the store only through short-lived links the
server signs ([Security](architecture/security.md)). [How uploads stay safe](#how-uploads-stay-safe)
describes what a link may write.

Only a server that runs the API needs all of these. One that serves the pages alone needs where the
browser's links point, for its Content Security Policy: `STORAGE_DRIVER`, `S3_ENDPOINT`,
`S3_BUCKET`, `S3_FORCE_PATH_STYLE` and `S3_PUBLIC_URL`, each set as on the API's server. If one
differs, the browser may block every upload and download, and no log says so.

A file never passes through the server:

- **Encrypted, a file is stored in chunks**, each encrypted on its own
  ([Encryption](architecture/encryption.md#the-format)), so the page seals a file as it reads it,
  into a copy it then sends, and opens one as it arrives.
- **A download is the browser's own.** The page reads the file from its link, decrypting it when
  the clip is encrypted, and hands it chunk by chunk to a service worker the app serves
  (`download-worker.js`, below the base path), which the browser downloads it from, in a hidden
  frame: the file is among the browser's downloads from its first byte, under its real name, with
  its progress, never held whole, and the file's row shows the same progress. The worker's scope is one folder no
  page is in (`clip-downloads/`), so it sees none of the app's requests; it holds no key and no
  link, only the bytes the page sends it. Where the browser has no service workers (a private
  window of Firefox), the page reads the file whole, then saves it at once.
- **A preview** is read whole into the page, decrypted the same way.
- **The CLI** (`copypaste upload`, `download`) reads a file from disk as it sends it, an
  encrypted one's sealed copy kept in a temporary file meanwhile, and writes a download to disk
  as it arrives, under its name only once it is complete: a download that fails leaves no file,
  and one it would have written over as it was.

`FILE_STORAGE_LIMIT_MB`, where you set it, caps what every clip's files hold together:
[The files](limits.md#the-files) says what counts and what
to set.

## A site without files

`STORAGE_DRIVER` unset, or `none`, runs the site with no file store: clips hold text alone. It
reads none of the `S3_*` settings. A host made with `--storage none` installs no storage driver
and says `none`.

- The server tells its clients the site takes no files (`GET /api/settings` says `maxFiles: 0`,
  whatever `CLIP_MAX_FILES` is), and refuses an upload, its confirmation and a download with
  `409 filesOff`.
- The pages offer no way to attach a file, and say the site takes none of one pasted or dropped.
  Text too long for a clip has to be shortened, as there is no file to move it into. `copypaste`
  refuses to attach a file.
- The CSP names no file store, the health check asks after the database alone, and the cleanup
  deletes no object.

Turn files off only on a site that holds none. One that does keeps them listed in their clips until they
expire (`CLIP_FILE_LIFETIME_DAYS`): each can be removed, not opened, and a burn-after-read clip
holding one is not revealed (`409 filesOff`) until its creator removes its files or they
expire, so it never burns with files no one can fetch. Their objects stay in the bucket, queued
for deletion, and are deleted once the site names its store again; the bucket is yours to empty
otherwise.

## Set up a store

For any store:

1. Create a **private** bucket.
2. Create a key that can read, write and delete objects in that bucket only.
3. Add a CORS rule allowing `GET` and `PUT`, with the `content-type` header, from your site's
   origin.
4. Check the store once (see [Check a store](#check-a-store)).

### Cloudflare R2

Create a bucket and an API token with **Object Read & Write** on that bucket only, then set:

```sh
STORAGE_DRIVER=s3
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com  # the 32 hex characters on R2's page
S3_REGION=auto
S3_FORCE_PATH_STYLE=true
```

The browser talks to R2 directly. If a network blocks R2's host name, set `S3_PUBLIC_URL` to a proxy
you run that forwards requests to R2 unchanged, such as a Cloudflare Worker. The proxy needs no
secret, since R2 still checks each link's signature, expiry and size, but it must respond to CORS
for your site. Every link then goes through it, with no fallback to R2's own host: while the proxy
is down or over its quota (Workers Free allows 100,000 requests a day), no file uploads or
downloads. Unset `S3_PUBLIC_URL` and redeploy to go back to R2's host.

### AWS S3

```sh
S3_ENDPOINT=https://s3.<region>.amazonaws.com
S3_REGION=<region>
```

Give an IAM user `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on the bucket's objects,
and `s3:ListBucket` on the bucket (without it, S3 responds to a missing object with 403 instead of
404). A bucket name with dots needs `S3_FORCE_PATH_STYLE=true`.

### Supabase Storage

In the same project as the database:

1. Turn on the S3 connection under **Storage → Settings** and create an access key there.
2. Set:

   ```sh
   S3_ENDPOINT=https://<project-ref>.storage.supabase.co/storage/v1/s3
   S3_REGION=<the project's region>
   S3_FORCE_PATH_STYLE=true
   S3_BUCKET=clip-files
   ```

The migrations create `clip-files` already. Another bucket's file size limit, and the
project's upload size limit, must allow 10 MB plus 4480 bytes (or `CLIP_MAX_FILE_MB` plus 448
bytes for each MB): the size of the largest encrypted file, which is stored in chunks of 64 KiB,
each 28 bytes larger. The S3 access key bypasses row-level security, like Supabase's secret key,
so keep it secret too.

### Other S3-compatible stores

Backblaze B2, MinIO, SeaweedFS, Wasabi and others work if they accept SigV4 pre-signed URLs and
refuse a body whose size differs from the signed `content-length`. [Checking the
store](#check-a-store) tells you. Set `S3_FORCE_PATH_STYLE=true` if the store doesn't serve buckets
as subdomains (MinIO's default).

`S3_PUBLIC_URL` points the browser's links at a proxy in front of the store. The proxy must keep
the store's own `Host` header, which the signature covers, and drop `X-Forwarded-Host`, which
SeaweedFS would check instead. `infra/docker/selfhost/Caddyfile` does both.

## Check a store

The check runs from a checkout of this repository (a generated host has no copy of it), on the
store's settings, set as for a host:

```sh
git clone https://github.com/lynstack/copypaste.git && cd copypaste && pnpm install
cp /path/to/your-host/.env apps/host-next/.env.local   # or export the variables
pnpm test:storage
```

It reads `STORAGE_DRIVER` and its settings from the environment or `apps/host-next/.env.local`, then
uploads, reads and deletes a few small objects under `contract-test/`. It fails if the store:

- accepts a body of the wrong size, or an expired upload link;
- can't copy an object inside the store, or lets a later upload to the source change the copy;
- serves a download as anything but an `application/octet-stream` attachment;
- keeps a download link working after it expires;
- serves its links from an origin the settings don't name (`fileOrigins`).

A store set to skip signature checks (some emulators are, by default) fails, as it should.

## Switching stores

Change the settings and redeploy. Files already stored stay in the old store and stop opening,
and the cleanup deletes objects only from the new one. Switch before clips have files, or copy
the objects across under the same keys.

## Writing a driver

A store that doesn't speak S3 well enough to pass the check (Azure Blob Storage, Google Cloud
Storage, your own server) needs a driver of its own:

1. A file in `packages/storage/src/` with a function that returns a `StorageDriver`.
2. The rules for its settings in `@copypaste/storage/settings`, and its name in
   `STORAGE_DRIVERS` (`packages/config/src/storage-settings.ts`).
3. Where its settings come from in `StorageSources`, beside it, which `CopypasteSources`
   (`packages/config/src/copypaste-config.ts`) holds as `storage`; the `StorageSettings` read from
   them, and the origins its links point at (`readFileOrigins`).
   Those are read from no secret: the Content Security Policy is built from them, on a server that
   may hold none.
4. A subpath of `@lynstack/copypaste` that exports it (`storage/<name>`), and its variables in
   `@copypaste/config/variables`, which writes every host's `.env.example`.
5. What a generated host gets for it (`packages/create-copypaste`): its variables in the
   template's `copypaste.config.ts`, and its loader in `STORAGE_LOADERS`, an `import()` of that
   subpath, so a host that doesn't choose it never loads it. `pnpm generate:host` then writes
   the reference host again.

The interface's comments say what each method must guarantee. The ones security rests on:

- `directUpload` returns a link the store refuses for any body but the declared size, and after
  it expires. Headers it asks the browser to send must also be allowed by the store's CORS rule.
- `downloadUrl` returns a link served as an attachment, never rendered: uploaders choose the
  stored content type.
- Both links point only at the origins `readFileOrigins` names for the driver's settings: the
  Content Security Policy allows no other.
- Nothing the browser receives holds a credential.

Then run `pnpm test:storage` against a real store ([Check a store](#check-a-store)).

## How uploads stay safe

A link still valid can't change a confirmed file:

1. The server signs an upload link the store refuses for any size but the declared one. The link
   writes a key of its own (`<file>.upload`).
2. Confirming the upload copies that object, inside the store, to a key of the confirmation's
   own (`<file>.<attempt>`), which no link writes.
3. The server records that key as the file's, then deletes the upload's object.
4. If that deletion doesn't happen, the cleanup deletes the object once an upload begun with the
   link can no longer complete (`UPLOAD_LANDS_WITHIN_SECONDS`, a day past the upload's
   deadline).

A second confirmation racing the first may copy what the link wrote since. It finds the file
recorded already and deletes its own copy.

Download links are served as attachments, never rendered.
[Files and the cleanup](architecture/concurrency.md#files-and-the-cleanup) has the whole
mechanism.
