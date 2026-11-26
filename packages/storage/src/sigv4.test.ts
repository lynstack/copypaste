import { describe, expect, it } from "vitest";
import { encode, signUrl } from "./sigv4.ts";

describe("encode", () => {
  it("escapes the characters encodeURIComponent leaves but RFC 3986 reserves", () => {
    expect(encode("a!b'c(d)e*f g/~")).toBe("a%21b%27c%28d%29e%2Af%20g%2F~");
  });
});

describe("signUrl", () => {
  // Example from the AWS S3 docs, "Authenticating Requests: Using Query Parameters".
  it("matches the AWS SigV4 pre-signed URL example", () => {
    const url = signUrl({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      expiresInSeconds: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt" +
        "?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
        "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("clamps the expiry to the 7-day maximum", () => {
    const url = signUrl({
      method: "GET",
      host: "h",
      path: "/p",
      region: "auto",
      accessKeyId: "k",
      secretAccessKey: "s",
      expiresInSeconds: 30 * 86400,
      now: new Date(0),
    });
    expect(new URL(url).searchParams.get("X-Amz-Expires")).toBe("604800");
  });

  it("points the URL at another origin, signed for the host", () => {
    const request = {
      method: "PUT" as const,
      host: "store.example",
      path: "/b/k",
      region: "auto",
      accessKeyId: "k",
      secretAccessKey: "s",
      expiresInSeconds: 60,
      now: new Date(0),
    };
    const direct = signUrl(request);
    const proxied = signUrl({ ...request, urlOrigin: "http://proxy.example:8080" });
    expect(proxied).toBe(direct.replace("https://store.example", "http://proxy.example:8080"));
  });
});
