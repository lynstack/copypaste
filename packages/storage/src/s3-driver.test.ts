import { createHash } from "node:crypto";
import { COPY_LANDS_WITHIN_SECONDS } from "@copypaste/core/limits";
import { fastestInTurn, recordTimeouts } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import type { S3Config } from "./s3-config.ts";
import {
  createS3Driver,
  DELETE_BATCH,
  failedDeletes,
  S3_COPY_TIMEOUT_MS,
  S3_DELETE_TIMEOUT_MS,
  S3_REQUEST_TIMEOUT_MS,
} from "./s3-driver.ts";

const CONFIG: S3Config = {
  endpoint: new URL("https://s3.example.test"),
  region: "eu-test-1",
  bucket: "files",
  accessKeyId: "key-id",
  secretAccessKey: "secret",
  forcePathStyle: true,
  publicOrigin: null,
};
const driver = (overrides: Partial<S3Config> = {}) => createS3Driver({ ...CONFIG, ...overrides });

/** Responds to every request with `status`, recording the method and URL of each. */
function stubFetch(status: number | ((url: URL) => number), headers: Record<string, string> = {}) {
  const calls: { method: string; url: URL }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      calls.push({ method: init?.method ?? "GET", url });
      const code = typeof status === "number" ? status : status(url);
      return new Response(null, { status: code, headers });
    }),
  );
  return calls;
}

describe("S3 driver URLs", () => {
  it("puts the bucket in the path when asked, each key segment encoded", async () => {
    const url = new URL(await driver().downloadUrl("a b/c+d/é", 60));
    expect(url.origin).toBe("https://s3.example.test");
    expect(url.pathname).toBe("/files/a%20b/c%2Bd/%C3%A9");
    expect(url.searchParams.get("X-Amz-Credential")).toMatch(/^key-id\/\d{8}\/eu-test-1\/s3\//);
  });

  it("puts the bucket in the host by default", async () => {
    const url = new URL(await driver({ forcePathStyle: false }).downloadUrl("clip/file", 60));
    expect(url.origin).toBe("https://files.s3.example.test");
    expect(url.pathname).toBe("/clip/file");
  });

  it("keeps the endpoint's scheme, port and path prefix", async () => {
    const endpoint = new URL("http://127.0.0.1:54321/storage/v1/s3/");
    const url = new URL(await driver({ endpoint }).downloadUrl("clip/file", 60));
    expect(url.origin).toBe("http://127.0.0.1:54321");
    expect(url.pathname).toBe("/storage/v1/s3/files/clip/file");
  });

  it("binds an upload to its size and needs no extra headers", async () => {
    const upload = await driver().directUpload("clip/file", 1234, 900);
    const url = new URL(upload.url);
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;host");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(upload.headers).toEqual({});
  });

  it("serves downloads as an opaque attachment", async () => {
    const url = new URL(await driver().downloadUrl("clip/file", 300));
    expect(url.searchParams.get("response-content-disposition")).toBe("attachment");
    expect(url.searchParams.get("response-content-type")).toBe("application/octet-stream");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  });

  it("points the browser's links at the public host, signed for the endpoint's own", async () => {
    vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
    const direct = await driver().directUpload("clip/file", 5, 60);
    const proxied = await driver({ publicOrigin: "https://files.example.test" }).directUpload(
      "clip/file",
      5,
      60,
    );
    expect(proxied.url).toBe(
      direct.url.replace("https://s3.example.test", "https://files.example.test"),
    );
  });

  it.each([
    ["the endpoint's, the bucket in the path", {}, "https://s3.example.test"],
    ["the bucket's own host", { forcePathStyle: false }, "https://files.s3.example.test"],
    [
      "the public host",
      { publicOrigin: "https://files.example.test" },
      "https://files.example.test",
    ],
  ])("points both of the browser's links at %s", async (_, overrides, origin) => {
    const store = driver(overrides);
    const upload = await store.directUpload("clip/file", 5, 60);
    expect(new URL(upload.url).origin).toBe(origin);
    expect(new URL(await store.downloadUrl("clip/file", 60)).origin).toBe(origin);
  });
});

describe("S3 driver requests", () => {
  it("reads an object's size from the endpoint itself, not the public host", async () => {
    const calls = stubFetch(200, { "content-length": "42" });
    expect(
      await driver({ publicOrigin: "https://files.example.test" }).objectSize("clip/file"),
    ).toBe(42);
    expect(calls).toEqual([
      { method: "HEAD", url: expect.objectContaining({ host: "s3.example.test" }) },
    ]);
  });

  it("asks for the size as stored, which a store compressing a HEAD leaves out", async () => {
    // As R2 responds to a HEAD of a JSON object: gzip, with no content-length, unless asked not to.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string, init?: RequestInit) => {
        const identity = new Headers(init?.headers).get("accept-encoding") === "identity";
        const headers: Record<string, string> = identity
          ? { "content-length": "1977781" }
          : { "content-encoding": "gzip" };
        return new Response(null, { status: 200, headers });
      }),
    );
    expect(await driver().objectSize("clip/file")).toBe(1977781);
  });

  it("fails when the store answers no size, rather than reading one", async () => {
    stubFetch(200, { "content-encoding": "gzip" });
    await expect(driver().objectSize("clip/file")).rejects.toThrow(
      "Storage HEAD answered no content-length",
    );
  });

  it("reads a missing object as null and fails on any other refusal", async () => {
    stubFetch(404);
    expect(await driver().objectSize("clip/file")).toBeNull();
    stubFetch(403);
    await expect(driver().objectSize("clip/file")).rejects.toThrow("Storage HEAD failed (403)");
  });

  /** Responds to every DeleteObjects with `answer`, recording what each request sent. */
  function stubDeletes(answer: (keys: string[]) => Response | Promise<Response>) {
    const sent: {
      url: URL;
      md5: string | null;
      type: string | null;
      keys: string[];
      body: string;
    }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const body = String(init?.body);
        const keys = [...body.matchAll(/<Key>(.*?)<\/Key>/g)].map(([, key = ""]) => key);
        sent.push({
          url: new URL(input),
          md5: new Headers(init?.headers).get("content-md5"),
          type: new Headers(init?.headers).get("content-type"),
          keys,
          body,
        });
        expect(init?.method).toBe("POST");
        return answer(keys);
      }),
    );
    return sent;
  }
  const xml = (errors: string) =>
    new Response(`<?xml version="1.0" encoding="UTF-8"?><DeleteResult>${errors}</DeleteResult>`);
  const error = (key: string, code: string) =>
    `<Error><Key>${key}</Key><Code>${code}</Code><Message>m</Message></Error>`;

  it("deletes keys by DeleteObjects, DELETE_BATCH at a time, signed with the body's MD5", async () => {
    const sent = stubDeletes(() => xml(""));
    const keys = Array.from({ length: 2 * DELETE_BATCH + 1 }, (_, i) => `clip/${i}`);
    expect(await driver().deleteObjects(keys)).toEqual([]);
    expect(sent.map((r) => r.keys)).toEqual([
      keys.slice(0, DELETE_BATCH),
      keys.slice(DELETE_BATCH, 2 * DELETE_BATCH),
      keys.slice(2 * DELETE_BATCH),
    ]);
    for (const { url, md5, type, body } of sent) {
      expect([url.origin, url.pathname, url.searchParams.get("delete")]).toEqual([
        "https://s3.example.test",
        "/files",
        "",
      ]);
      expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-md5;content-type;host");
      expect(md5).toBe(createHash("md5").update(body).digest("base64"));
      expect(type).toBe("application/xml");
      expect(body).toContain("<Quiet>true</Quiet>");
    }
  });

  it.each([
    ["in the host", { forcePathStyle: false }, "https://files.s3.example.test", "/"],
    [
      "under the endpoint's path",
      { endpoint: new URL("https://h.example.test/storage/v1/s3") },
      "https://h.example.test",
      "/storage/v1/s3/files",
    ],
  ])("asks the bucket %s", async (_, config, origin, pathname) => {
    const sent = stubDeletes(() => xml(""));
    await driver(config).deleteObjects(["clip/a"]);
    expect([sent[0]?.url.origin, sent[0]?.url.pathname]).toEqual([origin, pathname]);
  });

  it("names each key escaped, and reads back the ones that failed unescaped", async () => {
    const key = `clip/a&b<c>"d'`;
    const sent = stubDeletes(() => xml(error("clip/a&amp;b&lt;c&gt;&quot;d&#39;", "AccessDenied")));
    expect(await driver().deleteObjects([key])).toEqual([key]);
    expect(sent[0]?.body).toContain("<Key>clip/a&#38;b&#60;c&#62;&#34;d&#39;</Key>");
  });

  it("returns the keys the store couldn't delete, but one already gone", async () => {
    stubDeletes(() =>
      xml(
        error("clip/denied", "AccessDenied") +
          error("clip/gone", "NoSuchKey") +
          error("clip/x", "InternalError"),
      ),
    );
    const keys = ["clip/ok", "clip/denied", "clip/gone", "clip/x"];
    expect(await driver().deleteObjects(keys)).toEqual(["clip/denied", "clip/x"]);
  });

  it.each([
    ["refused whole", () => new Response("<Error/>", { status: 501 })],
    ["not answered", () => Promise.reject(new TypeError("fetch failed"))],
    [
      "answered 200 with an error",
      () => new Response('<?xml version="1.0"?><Error><Code>InternalError</Code></Error>'),
    ],
    ["answered 200 with a page", () => new Response("<html>Bad gateway</html>")],
    ["answered 200 with nothing", () => new Response("")],
  ])("returns every key of a batch the store %s, the others still deleted", async (_, refusal) => {
    let batches = 0;
    stubDeletes(() => (++batches === 2 ? refusal() : xml("")));
    const keys = Array.from({ length: DELETE_BATCH + 2 }, (_, i) => `clip/${i}`);
    expect(await driver().deleteObjects(keys)).toEqual(keys.slice(DELETE_BATCH));
  });

  it("sends nothing for no keys", async () => {
    const sent = stubDeletes(() => xml(""));
    expect(await driver().deleteObjects([])).toEqual([]);
    expect(sent).toEqual([]);
  });

  describe("copyObject", () => {
    /** Responds to the copy with `status` and `body`, recording the URL and headers it sent. */
    function stubCopy(status: number, body: string) {
      const sent: { method: string; url: URL; source: string | null }[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string, init?: RequestInit) => {
          sent.push({
            method: init?.method ?? "GET",
            url: new URL(input),
            source: new Headers(init?.headers).get("x-amz-copy-source"),
          });
          return new Response(body, { status });
        }),
      );
      return sent;
    }

    const COPIED = '<?xml version="1.0"?><CopyObjectResult><ETag>"e"</ETag></CopyObjectResult>';

    it("copies inside the store, naming the source by bucket and key, signed", async () => {
      const sent = stubCopy(200, COPIED);
      await driver().copyObject("clip/a file.upload", "clip/a file");
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ method: "PUT", source: "/files/clip/a%20file.upload" });
      expect(sent[0]?.url.pathname).toBe("/files/clip/a%20file");
      expect(sent[0]?.url.searchParams.get("X-Amz-SignedHeaders")).toBe("host;x-amz-copy-source");
    });

    it.each([
      ["a refusal", 404, "<Error><Code>NoSuchKey</Code></Error>", "Storage copy failed (404)"],
      [
        "an error once the copy began",
        200,
        "<Error><Code>InternalError</Code></Error>",
        "Storage copy answered no CopyObjectResult",
      ],
    ])("fails on %s", async (_, status, body, error) => {
      stubCopy(status, body);
      await expect(driver().copyObject("clip/f.upload", "clip/f")).rejects.toThrow(error);
    });
  });

  it("gives up on each answer after its timeout: a HEAD's, each DeleteObjects's, a copy's", async () => {
    const timeouts = recordTimeouts();
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string, init?: RequestInit) => {
        signals.push(init?.signal);
        return new Response(null, { status: 404 });
      }),
    );
    await driver().objectSize("clip/file");
    await driver().deleteObjects(Array.from({ length: DELETE_BATCH + 1 }, (_, i) => `clip/${i}`));
    await driver()
      .copyObject("clip/file.upload", "clip/file")
      .catch(() => {});
    expect(timeouts.map(({ ms }) => ms)).toEqual([
      S3_REQUEST_TIMEOUT_MS,
      S3_DELETE_TIMEOUT_MS,
      S3_DELETE_TIMEOUT_MS,
      S3_COPY_TIMEOUT_MS,
    ]);
    // Each request got the signal made for it, by identity: two signals compare equal by value.
    expect(signals.map((signal) => timeouts.findIndex((made) => made.signal === signal))).toEqual([
      0, 1, 2, 3,
    ]);
  });
});

describe("S3_COPY_TIMEOUT_MS", () => {
  it("gives up on a copy well before its key's tombstone may fall due", () => {
    // A copy the store finishes after the request gave up is still written under its tombstone.
    expect(S3_COPY_TIMEOUT_MS * 10).toBeLessThanOrEqual(COPY_LANDS_WITHIN_SECONDS * 1000);
  });
});

describe("failedDeletes", () => {
  const doc = (body: string) => `<DeleteResult>${body}</DeleteResult>`;
  const failed = (key: string) => `<Error><Key>${key}</Key><Code>AccessDenied</Code></Error>`;

  it.each([
    {
      case: "an error left open at the end",
      body: `${failed("a")}<Error><Key>b</Key>`,
      keys: ["a"],
    },
    { case: "an error with no key", body: "<Error><Code>AccessDenied</Code></Error>", keys: [] },
    {
      case: "an error with a key left open",
      body: "<Error><Key>a<Code>X</Code></Error>",
      keys: [],
    },
    {
      case: "an error naming two keys",
      body: "<Error><Key>a</Key><Key>b</Key></Error>",
      keys: ["a"],
    },
    {
      case: "a NoSuchKey left open",
      body: "<Error><Key>a</Key><Code>NoSuchKey</Error>",
      keys: ["a"],
    },
    { case: "an error opened inside one", body: "<Error><Error><Key>a</Key></Error>", keys: ["a"] },
  ])("reads $case", ({ body, keys }) => {
    expect(failedDeletes(doc(body))).toEqual(keys);
  });

  /**
   * How many times slower than a response of as many plain errors a hostile one may be read:
   * linear reads measure under 1, quadratic ones past 200.
   */
  const HOSTILE_SLOWER_AT_MOST = 20;

  it.each([
    { case: "many errors left open", body: "<Error>a".repeat(10_000) },
    { case: "many keys left open", body: `<Error>${"<Key>a".repeat(10_000)}</Error>` },
    {
      case: "many codes left open",
      body: `<Error><Key>k</Key>${"<Code>a".repeat(10_000)}</Error>`,
    },
  ])("reads $case in linear time", ({ body }) => {
    const hostile = doc(body);
    const plain = doc(failed("k").repeat(Math.ceil(body.length / failed("k").length)));
    // Compared with a plain response read in turn, so a machine busy with other tests slows both.
    const { ms, baselineMs } = fastestInTurn(
      () => failedDeletes(hostile),
      () => failedDeletes(plain),
    );
    expect(ms).toBeLessThan(HOSTILE_SLOWER_AT_MOST * baselineMs);
  });
});
