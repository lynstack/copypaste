# File storage

Attached files live in an object store. The app talks to one interface, `StorageDriver`
(`@copypaste/storage`), and each driver speaks one store API, named by `STORAGE_DRIVER`. Today
there is one, `s3` (the default), which Cloudflare R2, AWS S3, Supabase Storage, SeaweedFS and
most other stores speak: each store is a set of values for its settings, listed below.

| `STORAGE_DRIVER` | API                | Settings                                                                                                                             |
| ---------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `s3` (default)   | Amazon S3's, SigV4 | `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, optional `S3_FORCE_PATH_STYLE`, `S3_PUBLIC_URL` |

The browser never holds a credential. The server signs short-lived links: an upload link the
store refuses for any size but the declared one, and download links served as attachments, never
rendered. The upload link writes a key of its own (`<file>.upload`); confirming the upload copies
it inside the store to a key of that confirmation's own (`<file>.<attempt>`), which no link
writes, records that key as the file's, then deletes the upload's object (else the cleanup does,
once an upload begun with the link can no longer complete: `UPLOAD_LANDS_WITHIN_SECONDS`, a day past
the upload's deadline). So a link still valid can't change a confirmed file: a confirmation
racing the first, which may copy what the link wrote since, finds the file recorded and deletes
its own copy.

What every clip's files hold together is capped by `FILE_STORAGE_LIMIT_MB` (8000 by default,
within R2's free 10 GB): past it, a new upload is refused. Set it below what your store's plan
holds, 800 on Supabase Storage's free 1 GB; [Configuration](configuration.md#limits) says what
counts.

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
project's upload size limit, must allow 10 MB plus 28 bytes (or `CLIP_MAX_FILE_MB` plus 28
bytes): the size of the largest encrypted file. The S3 access key bypasses row-level security,
like Supabase's secret key, so keep it secret too.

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
- serves its links from an origin the driver didn't declare.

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
   `STORAGE_DRIVERS`.
3. Where its settings come from in `CopypasteSources` (`packages/config/src/storage-settings.ts`),
   and the `StorageSettings` read from them, with the origins its links point at.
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
- `browserOrigins` names every origin those links point at, from settings alone. The Content
  Security Policy is built from the same origins in `StorageSettings`, read without loading the
  driver.
- Nothing the browser receives holds a credential.

Then run `pnpm test:storage` against a real store ([Check a store](#check-a-store)).
