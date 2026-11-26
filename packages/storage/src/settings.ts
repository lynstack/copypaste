import { isBareOrigin } from "@copypaste/core/origin";
import * as v from "valibot";

// The rules of a store's settings, each message naming no setting: the config puts its name first.

/** S3's bucket naming rules: a bucket name becomes part of a host name. */
export const BucketName = v.pipe(
  v.string(),
  v.regex(
    /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
    "must be 3 to 63 lowercase letters, digits, dots or hyphens",
  ),
);

const NOT_AN_ENDPOINT =
  "must be an http(s) URL with no query, e.g. https://s3.us-east-1.amazonaws.com";

/** The S3 API's address (`S3Config.endpoint`): http(s), with a path prefix at most. */
export const S3Endpoint = v.pipe(
  v.string(),
  v.url(NOT_AN_ENDPOINT),
  v.transform((value) => new URL(value)),
  v.check(
    (url) => ["https:", "http:"].includes(url.protocol) && !url.search && !url.hash,
    NOT_AN_ENDPOINT,
  ),
);

/**
 * A proxy in front of the store, which the browser reaches (`S3Config.publicOrigin`): a host name,
 * over https, or an http(s) origin such as a local one. Read as its origin.
 */
export const PublicOrigin = v.pipe(
  v.string(),
  v.transform((value) => (value.includes("://") ? value : `https://${value}`)),
  v.check(
    isBareOrigin,
    "must be a host name, e.g. files.example.com, or an origin, e.g. http://localhost:8787",
  ),
);

/** Whether the bucket goes in the path (`S3Config.forcePathStyle`): true or false. */
export const PathStyle = v.pipe(
  v.string(),
  v.check((value) => value === "true" || value === "false", "must be true or false"),
  v.transform((value) => value === "true"),
);
