import { createHash } from "node:crypto";
import { OPAQUE_MIME } from "@copypaste/core/files";
import { s3BrowserOrigin, s3Host, s3OwnOrigin, type S3Config } from "./s3-config.ts";
import { encode, signUrl, type Method } from "./sigv4.ts";
import type { StorageDriver } from "./storage-driver.ts";

/** The most keys one DeleteObjects request may name, as S3 caps it. */
export const DELETE_BATCH = 1_000;

/**
 * How long a request the server makes to the store waits for its response: a store that hangs
 * would otherwise hold the request, or the cleanup, until the host's own limit. A HEAD's.
 */
export const S3_REQUEST_TIMEOUT_MS = 10_000;
/** A DeleteObjects's, which names up to `DELETE_BATCH` keys: one past it is tried again later. */
export const S3_DELETE_TIMEOUT_MS = 30_000;
/** A CopyObject's, which copies up to the largest file a site stores (4 GB) inside the store. */
export const S3_COPY_TIMEOUT_MS = 120_000;

const xmlEscape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const xmlUnescape = (text: string) =>
  text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) =>
    entity.startsWith("#")
      ? String.fromCodePoint(Number(entity.slice(1).replace(/^x/i, "0x")))
      : (ENTITIES[entity.toLowerCase()] ?? ""),
  );

/**
 * A DeleteObjects body naming `keys`, whose response names only those that failed (`Quiet`). The
 * keys must be text XML can carry (no control characters): the app's are `<uuid>/<uuid>.upload` and
 * `<uuid>/<uuid>.<uuid>` (`uploadPathOf`, `copyPathOf` in `@copypaste/core`).
 */
export const deleteObjectsBody = (keys: string[]) =>
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Quiet>true</Quiet>' +
  keys.map((key) => `<Object><Key>${xmlEscape(key)}</Key></Object>`).join("") +
  "</Delete>";

/**
 * The keys a DeleteObjects response says it couldn't delete; one already gone (`NoSuchKey`, which
 * S3 itself never reports) counts as deleted. Null for a response that isn't a `DeleteResult`:
 * S3, or a proxy before it, may return 200 with an error or a page, which deleted nothing known.
 */
export function failedDeletes(answer: string): string[] | null {
  if (!/^\s*(<\?xml[^>]*\?>\s*)?<DeleteResult[\s/>]/.test(answer)) return null;
  return elementTexts(answer, "Error").flatMap((error) => {
    const [key] = elementTexts(error, "Key");
    const [code] = elementTexts(error, "Code");
    return key === undefined || code === "NoSuchKey" ? [] : [xmlUnescape(key)];
  });
}

/**
 * The text of each `<tag>…</tag>` in `xml`, in order, each to its first `</tag>`. Found by
 * `indexOf`: a lazy regex would read to the end from each `<tag>` that never closes.
 */
function elementTexts(xml: string, tag: string): string[] {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const texts: string[] = [];
  for (let at = xml.indexOf(open); at !== -1;) {
    const from = at + open.length;
    const end = xml.indexOf(close, from);
    if (end === -1) break;
    texts.push(xml.slice(from, end));
    at = xml.indexOf(open, end + close.length);
  }
  return texts;
}

/** Any store that speaks the S3 API and accepts SigV4 pre-signed URLs. */
export function createS3Driver(config: S3Config): StorageDriver {
  const prefix = config.endpoint.pathname.replace(/\/+$/, "");
  const host = s3Host(config);
  const ownOrigin = s3OwnOrigin(config);
  const browserOrigin = s3BrowserOrigin(config);

  /** The path of `key` in the bucket, or of the bucket itself for null. */
  const objectPath = (key: string | null) => {
    const bucket = config.forcePathStyle ? `/${encode(config.bucket)}` : "";
    if (key === null) return `${prefix}${bucket || "/"}`;
    return `${prefix}${bucket}/${key.split("/").map(encode).join("/")}`;
  };

  const sign = (
    method: Method,
    key: string | null,
    expiresInSeconds: number,
    opts: { headers?: Record<string, string>; query?: Record<string, string>; origin?: string },
  ) =>
    signUrl({
      method,
      host,
      urlOrigin: opts.origin ?? ownOrigin,
      path: objectPath(key),
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      expiresInSeconds,
      now: new Date(),
      headers: opts.headers,
      query: opts.query,
    });

  return {
    async directUpload(key, size, expiresInSeconds) {
      // Signed, so the store refuses a body of any other size.
      const headers = { "content-length": String(size) };
      return {
        url: sign("PUT", key, expiresInSeconds, { headers, origin: browserOrigin }),
        headers: {},
      };
    },

    async downloadUrl(key, expiresInSeconds) {
      return sign("GET", key, expiresInSeconds, {
        origin: browserOrigin,
        query: {
          "response-content-disposition": "attachment",
          "response-content-type": OPAQUE_MIME,
        },
      });
    },

    async objectSize(key) {
      // A store may compress a text type it serves (R2 gzips JSON), dropping its content-length.
      const res = await fetch(sign("HEAD", key, 60, {}), {
        method: "HEAD",
        cache: "no-store",
        headers: { "accept-encoding": "identity" },
        signal: AbortSignal.timeout(S3_REQUEST_TIMEOUT_MS),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Storage HEAD failed (${res.status})`);
      const length = res.headers.get("content-length");
      if (length === null) throw new Error("Storage HEAD answered no content-length");
      return Number(length);
    },

    async copyObject(from, to) {
      // The source as S3 names it: the bucket and the key, each segment encoded.
      const source = `/${encode(config.bucket)}/${from.split("/").map(encode).join("/")}`;
      const headers = { "x-amz-copy-source": source };
      const res = await fetch(sign("PUT", to, 60, { headers }), {
        method: "PUT",
        cache: "no-store",
        headers,
        signal: AbortSignal.timeout(S3_COPY_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Storage copy failed (${res.status})`);
      // S3 may return 200 and then report an error in the body, once a long copy has begun.
      if (!/<CopyObjectResult[\s/>]/.test(await res.text())) {
        throw new Error("Storage copy answered no CopyObjectResult");
      }
    },

    async deleteObjects(keys) {
      const failed: string[] = [];
      for (let start = 0; start < keys.length; start += DELETE_BATCH) {
        const batch = keys.slice(start, start + DELETE_BATCH);
        const body = deleteObjectsBody(batch);
        // S3 requires the body's digest; Supabase Storage reads the body only as declared XML.
        const headers = {
          "content-md5": createHash("md5").update(body).digest("base64"),
          "content-type": "application/xml",
        };
        try {
          const res = await fetch(sign("POST", null, 60, { headers, query: { delete: "" } }), {
            method: "POST",
            cache: "no-store",
            headers,
            body,
            signal: AbortSignal.timeout(S3_DELETE_TIMEOUT_MS),
          });
          const reported = res.ok ? failedDeletes(await res.text()) : null;
          failed.push(...(reported ?? batch));
        } catch {
          // No response: any of them may be deleted, or none; each is tried again later.
          failed.push(...batch);
        }
      }
      return failed;
    },
  };
}
