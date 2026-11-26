// What an S3-compatible store is reached by, apart from its driver: a host's config reads where
// the browser's links point from settings alone, loading none of the driver.

export type S3Config = {
  /** Scheme, host and any path prefix of the S3 API, e.g. `https://s3.us-east-1.amazonaws.com`. */
  endpoint: URL;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Bucket in the path (`endpoint/bucket/key`) rather than the host (`bucket.endpoint/key`). */
  forcePathStyle: boolean;
  /**
   * Origin the browser's links point at instead: a proxy that forwards to the endpoint unchanged.
   */
  publicOrigin: string | null;
};

/** The host the store's requests are signed for: the endpoint's, the bucket first unless pathed. */
export const s3Host = (config: S3Config) =>
  config.forcePathStyle ? config.endpoint.host : `${config.bucket}.${config.endpoint.host}`;

/** The store's own origin, which the server's requests go to. */
export const s3OwnOrigin = (config: S3Config) => `${config.endpoint.protocol}//${s3Host(config)}`;

/** The origin the browser's links point at: the proxy's when one is set, else the store's own. */
export const s3BrowserOrigin = (config: S3Config) => config.publicOrigin ?? s3OwnOrigin(config);
