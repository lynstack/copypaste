---
"@lynstack/copypaste": minor
"@lynstack/create-copypaste": minor
---

**Breaking**: the proxy reads where files are from the settings alone. It no longer needs the file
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
