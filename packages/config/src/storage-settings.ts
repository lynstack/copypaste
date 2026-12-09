import { LoggableError } from "@copypaste/logger/exception";
import { s3BrowserOrigin, type S3Config } from "@copypaste/storage/s3-config";
import { BucketName, PathStyle, PublicOrigin, S3Endpoint } from "@copypaste/storage/settings";
import { noSettings, oneOf, optional, readSettings, required, TEXT } from "./read-settings.ts";
import type { Source } from "./source.ts";

/** The file stores' APIs, by name. R2 and the others speak S3's. */
export const STORAGE_DRIVERS = ["s3"] as const;
export type StorageDriverName = (typeof STORAGE_DRIVERS)[number];

/**
 * What the driver setting says of a host that runs without a file store, and what it means
 * unset: it takes no files (`NO_FILES`), refuses every upload and download, and its pages offer
 * none. A host that takes files names its store's driver.
 */
export const NO_FILE_STORE = "none";

/** What the driver setting may say: a file store's driver, or `NO_FILE_STORE`. */
export const STORAGE_CHOICES = [...STORAGE_DRIVERS, NO_FILE_STORE] as const;

/** What an error names the file store's driver setting by when the config file sets it. */
export const STORAGE_DRIVER_KEY = "storage.driver";

/** Where the file store's settings come from. */
export type StorageSources = {
  /** The store's API (`STORAGE_CHOICES`): a driver, or `NO_FILE_STORE` (as unset). */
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

/**
 * Whether the host runs a file store: false when its driver setting says `NO_FILE_STORE` or is
 * unset. It checks nothing, so it never throws: a malformed setting counts as one, and throws where
 * `readStorage` reads it.
 */
export const hasFileStore = (sources: StorageSources): boolean =>
  (sources.driver.read().value || NO_FILE_STORE) !== NO_FILE_STORE;

/**
 * The file store's settings `sources` give, by the driver they choose; throws a `LoggableError`
 * when malformed, and for a host that runs without a file store (`hasFileStore`).
 */
export function readStorage(sources: StorageSources): StorageSettings {
  const storageOf: { [N in StorageDriverName]: () => Extract<StorageSettings, { driver: N }> } = {
    s3: () => ({ driver: "s3", ...withOrigins(s3Store(sources)) }),
  };
  const chosen = optional(sources.driver, oneOf(STORAGE_CHOICES));
  const choice =
    readSettings({ [STORAGE_DRIVER_KEY]: chosen })[STORAGE_DRIVER_KEY] ?? NO_FILE_STORE;
  if (choice === NO_FILE_STORE) {
    throw new LoggableError("File storage is off: this host reaches no file store");
  }
  return storageOf[choice]();
}
