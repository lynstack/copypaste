# @copypaste/storage

Where attached files are kept: the `StorageDriver` interface every store implements, and one
driver for any S3-compatible store (Cloudflare R2, AWS S3, Supabase Storage, SeaweedFS, MinIO,
…). Node only.

> Internal to the CopyPaste monorepo: `private`, not published on its own:
> `@lynstack/copypaste` builds it in.

## Usage

```ts
import { createS3Driver } from "@copypaste/storage/s3";

const files = createS3Driver({
  endpoint: new URL("https://<account>.r2.cloudflarestorage.com"),
  region: "auto",
  bucket: "clip-files",
  accessKeyId,
  secretAccessKey,
  forcePathStyle: true,
  publicOrigin: null,
});
```

## Exports

| Import                         | Contents                                                                                                 |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `@copypaste/storage/driver`    | The `StorageDriver` interface and the guarantees each method owes                                        |
| `@copypaste/storage/s3`        | `createS3Driver`                                                                                         |
| `@copypaste/storage/s3-config` | `S3Config`, its part with no secret (`S3Address`), and the origin its links point at (`s3BrowserOrigin`) |
| `@copypaste/storage/sigv4`     | AWS Signature V4 presigning, done locally                                                                |
| `@copypaste/storage/settings`  | Rules for the store's settings (`BucketName`, `S3Endpoint`, …)                                           |

## Notes

- The browser never gets a key. It uploads and downloads through short-lived signed links.
- `pnpm test:storage` (in `apps/host-next`) runs the driver contract against a real store.

## See also

- [File storage](../../docs/file-storage.md), including how to write a driver
