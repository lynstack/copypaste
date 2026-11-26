import { s3BrowserOrigin, type S3Config } from "@copypaste/storage/s3-config";
import { BucketName, PathStyle, PublicOrigin, S3Endpoint } from "@copypaste/storage/settings";
import { noSettings, oneOf, optional, readSettings, required, TEXT } from "./read-settings.ts";
import type { Source } from "./source.ts";

/** The file stores' APIs, by name; the first is the default. R2 and the others speak S3's. */
export const STORAGE_DRIVERS = ["s3"] as const;
export type StorageDriverName = (typeof STORAGE_DRIVERS)[number];

/** What an error names the file store's driver setting by when the config file sets it. */
export const STORAGE_DRIVER_KEY = "storage.driver";

/** Where the file store's settings come from. */
export type StorageSources = {
  driver: Source;
  s3?: {
    endpoint: Source;
    region: Source;
    bucket: Source;
    accessKeyId: Source;
    secretAccessKey: Source;
    forcePathStyle: Source;
    publicOrigin: Source;
  };
};

/**
 * The file store's settings, by its driver, with the origins its links point at
 * (`StorageDriver.browserOrigins`): the CSP reads them on every request, loading no driver.
 */
export type StorageSettings = { driver: "s3" } & S3Config & { browserOrigins: string[] };

function s3Store(sources: StorageSources): S3Config {
  const s3 = sources.s3 ?? noSettings("s3");
  const { forcePathStyle, ...rest } = readSettings({
    endpoint: required(s3.endpoint, S3Endpoint),
    region: required(s3.region, TEXT),
    bucket: required(s3.bucket, BucketName),
    accessKeyId: required(s3.accessKeyId, TEXT),
    secretAccessKey: required(s3.secretAccessKey, TEXT),
    forcePathStyle: optional(s3.forcePathStyle, PathStyle),
    publicOrigin: optional(s3.publicOrigin, PublicOrigin),
  });
  return { ...rest, forcePathStyle: forcePathStyle ?? false };
}

const withOrigins = (store: S3Config) => ({ ...store, browserOrigins: [s3BrowserOrigin(store)] });

/** The file store's settings `sources` give, by the driver they choose; throws when malformed. */
export function readStorage(sources: StorageSources): StorageSettings {
  const storageOf: { [N in StorageDriverName]: () => Extract<StorageSettings, { driver: N }> } = {
    s3: () => ({ driver: "s3", ...withOrigins(s3Store(sources)) }),
  };
  const chosen = optional(sources.driver, oneOf(STORAGE_DRIVERS));
  const driver =
    readSettings({ [STORAGE_DRIVER_KEY]: chosen })[STORAGE_DRIVER_KEY] ?? STORAGE_DRIVERS[0];
  return storageOf[driver]();
}
