import { createHash, createHmac } from "node:crypto";

// S3 SigV4 pre-signed URLs, signed locally so issuing one costs no round trip.

export type Method = "GET" | "PUT" | "HEAD" | "DELETE" | "POST";

/** RFC 3986 encoding as SigV4 requires. */
export function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();

/** `expiresInSeconds` is clamped to SigV4's range of 1 s to 7 days. */
export type SignRequest = {
  method: Method;
  host: string;
  /**
   * Where the URL points, when not `https://${host}`: an http endpoint, or a proxy that forwards
   * to `host` unchanged. The signature still covers `host`.
   */
  urlOrigin?: string;
  /** Already-encoded absolute path, e.g. `/bucket/some%20key`. */
  path: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  expiresInSeconds: number;
  now: Date;
  /** Extra headers the client must send exactly as signed (names in lower case). */
  headers?: Record<string, string>;
  /** Extra signed query parameters, e.g. S3 `response-content-disposition` overrides. */
  query?: Record<string, string>;
};

/** SigV4 query-string signing. Pure: the same request always gives the same URL. */
export function signUrl(r: SignRequest): string {
  const amzDate = r.now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${r.region}/s3/aws4_request`;

  const headers: Record<string, string> = { ...r.headers, host: r.host };
  const signedHeaders = Object.keys(headers).sort();

  const params: Record<string, string> = {
    ...r.query,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${r.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(Math.min(Math.max(1, Math.floor(r.expiresInSeconds)), 604_800)),
    "X-Amz-SignedHeaders": signedHeaders.join(";"),
  };
  const query = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, value]) => `${encode(k)}=${encode(value)}`)
    .join("&");

  const canonicalRequest = [
    r.method,
    r.path,
    query,
    signedHeaders.map((h) => `${h}:${headers[h]}\n`).join(""),
    signedHeaders.join(";"),
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${r.secretAccessKey}`, date), r.region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");

  return `${r.urlOrigin ?? `https://${r.host}`}${r.path}?${query}&X-Amz-Signature=${signature}`;
}
