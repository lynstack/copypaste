import {
  MAX_STORED_FILE_BYTES,
  MAX_STORED_TEXT_BYTES,
  SITE_LIMIT_BOUNDS,
} from "@copypaste/core/limits";
import { CLIP_CREATED_AT_HEADER, CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { HttpError } from "./http.ts";
import {
  parseClipRef,
  parseExtendBody,
  parseFileId,
  parseHeader,
  parseNewFileBody,
  parseRealtimeBody,
  parseSaveBody,
  parseSlug,
  readJson,
} from "./request-parsing.ts";

/**
 * Asserts that `fn` throws an HttpError with this status, a message matching `message`, and `code`.
 */
function expectHttpError(fn: () => unknown, status: number, message?: RegExp, code?: string) {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(status);
    if (message) expect((err as HttpError).message).toMatch(message);
    expect((err as HttpError).code).toBe(code);
    return;
  }
  throw new Error("expected an HttpError");
}

const SALT = "AAAAAAAAAAAAAAAAAAAAAA==";

describe("parseSaveBody", () => {
  it("accepts the version the words were typed on", () => {
    expect(parseSaveBody({ baseVersion: 3 }).baseVersion).toBe(3);
  });

  it.each([0, -1, 1.5, "3"])("rejects baseVersion %j", (baseVersion) => {
    expectHttpError(() => parseSaveBody({ baseVersion }), 400);
  });

  // As PostgREST writes a timestamptz, and as the fixtures do.
  it.each(["2026-11-20T07:40:12.123456+00:00", "2026-01-01T00:00:00.000Z"])(
    "accepts the clip the words were typed on, by its createdAt %j",
    (baseCreatedAt) => {
      expect(parseSaveBody({ baseCreatedAt }).baseCreatedAt).toBe(baseCreatedAt);
    },
  );

  it.each(["", "yesterday", 1])("rejects baseCreatedAt %j", (baseCreatedAt) => {
    expectHttpError(() => parseSaveBody({ baseCreatedAt }), 400);
  });

  it("accepts an empty body, with no key check", () => {
    expect(parseSaveBody({})).toEqual({ keyCheck: null });
  });

  it("passes through valid fields", () => {
    expect(
      parseSaveBody({
        content: "hi",
        encrypted: true,
        salt: SALT,
        keyKind: "passphrase",
        kdfIterations: 600_000,
        keyCheck: SAVE_CASE.keyCheck,
        burnAfterRead: true,
        createOnly: true,
        ttlMinutes: 60,
      }),
    ).toEqual({
      content: "hi",
      encrypted: true,
      salt: SALT,
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: SAVE_CASE.keyCheck,
      burnAfterRead: true,
      createOnly: true,
      ttlMinutes: 60,
    });
  });

  it.each([1, SITE_LIMIT_BOUNDS.lifetimeMinutes.max])("accepts ttlMinutes %i", (ttl) => {
    expect(parseSaveBody({ ttlMinutes: ttl }).ttlMinutes).toBe(ttl);
  });

  it("accepts ttlMinutes: null for clips that never expire", () => {
    expect(parseSaveBody({ ttlMinutes: null }).ttlMinutes).toBeNull();
  });

  it("refuses an encrypted save without its iteration count", () => {
    expectHttpError(() => parseSaveBody({ encrypted: true, salt: SALT }), 400);
    expect(
      parseSaveBody({
        encrypted: true,
        salt: SALT,
        keyKind: "passphrase",
        kdfIterations: 600_000,
        keyCheck: SAVE_CASE.keyCheck,
      }),
    ).toMatchObject({
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: SAVE_CASE.keyCheck,
    });
  });

  it.each([1, 1_000_000, "600000"])("rejects kdfIterations %j", (kdfIterations) => {
    expectHttpError(() => parseSaveBody({ encrypted: true, salt: SALT, kdfIterations }), 400);
  });

  it("drops the salt of an unencrypted clip", () => {
    expect(parseSaveBody({ encrypted: false, salt: SALT }).salt).toBeUndefined();
  });

  it("rejects non-string content", () => expectHttpError(() => parseSaveBody({ content: 1 }), 400));

  it("takes content up to any site's largest text, encrypted", () => {
    const content = "x".repeat(MAX_STORED_TEXT_BYTES);
    expect(parseSaveBody({ content }).content).toBe(content);
  });

  it("rejects content over any site's largest text, encrypted, with 413", () => {
    const content = "x".repeat(MAX_STORED_TEXT_BYTES + 1);
    expectHttpError(() => parseSaveBody({ content }), 413, undefined, "tooLarge");
  });

  it("measures the content limit in UTF-8 bytes, not characters", () => {
    const emoji = "😀".repeat(MAX_STORED_TEXT_BYTES / 4 + 1); // 4 bytes each
    expectHttpError(() => parseSaveBody({ content: emoji }), 413, undefined, "tooLarge");
  });

  it.each(["a\u0000b", "a\ud800b"])("refuses content %j, which can't be stored", (content) => {
    expectHttpError(() => parseSaveBody({ content }), 400, undefined, "unstorableText");
  });

  it.each([undefined, "short", "not base64!!!!!!!!!!"])(
    "rejects encryption with salt %j",
    (salt) => {
      expectHttpError(
        () =>
          parseSaveBody({
            encrypted: true,
            salt,
            keyKind: "passphrase",
            kdfIterations: 600_000,
            keyCheck: SAVE_CASE.keyCheck,
          }),
        400,
      );
    },
  );

  it.each(["encrypted", "burnAfterRead", "createOnly", "mustExist"])(
    "rejects a non-boolean %s",
    (key) => expectHttpError(() => parseSaveBody({ [key]: "yes" }), 400),
  );

  it.each([null, "AAAAAAAAAAAAAAAAAAAAAA=="])("parses expectSalt %j", (expectSalt) => {
    expect(parseSaveBody({ expectSalt })).toMatchObject({ expectSalt });
  });

  it.each(["short", 1, true])("rejects expectSalt %j", (expectSalt) => {
    expectHttpError(() => parseSaveBody({ expectSalt }), 400);
  });

  it.each([0, -1, 1.5, SITE_LIMIT_BOUNDS.lifetimeMinutes.max + 1, "60"])(
    "rejects ttlMinutes %j",
    (ttl) => {
      expectHttpError(() => parseSaveBody({ ttlMinutes: ttl }), 400);
    },
  );
});

describe("parseExtendBody", () => {
  const base = { baseExpiryVersion: 0 };

  it("parses minutes", () =>
    expect(parseExtendBody({ minutes: 15, ...base })).toEqual({ minutes: 15, ...base }));

  it("parses a lifetime, null keeping the clip while in use", () => {
    expect(parseExtendBody({ ttlMinutes: null, ...base })).toEqual({ ttlMinutes: null, ...base });
    expect(parseExtendBody({ ttlMinutes: 30, ...base })).toEqual({ ttlMinutes: 30, ...base });
  });

  it("requires exactly one of minutes or ttlMinutes", () => {
    expectHttpError(() => parseExtendBody(base), 400, /^Send either minutes or ttlMinutes$/);
    expectHttpError(
      () => parseExtendBody({ minutes: 5, ttlMinutes: null, ...base }),
      400,
      /^Send either minutes or ttlMinutes$/,
    );
  });

  it("requires the expiry version the change was chosen at", () =>
    expectHttpError(() => parseExtendBody({ minutes: 15 }), 400, /"baseExpiryVersion"/));

  it.each([0, -5, 2.5, "15"])("rejects minutes %j", (minutes) => {
    expectHttpError(
      () => parseExtendBody({ minutes, ...base }),
      400,
      /^minutes must be a positive integer$/,
    );
  });

  it.each([0, 2.5, "30"])("rejects ttlMinutes %j", (ttlMinutes) =>
    expectHttpError(() => parseExtendBody({ ttlMinutes, ...base }), 400, /^ttlMinutes must be/),
  );
});

describe("parseNewFileBody", () => {
  it("accepts a valid file and defaults an empty mime type", () => {
    expect(parseNewFileBody({ name: "a.png", mime: "", size: 10, salt: null })).toEqual({
      name: "a.png",
      mime: "application/octet-stream",
      size: 10,
      salt: null,
    });
  });

  it("requires the salt the file was encrypted with, or null", () => {
    expectHttpError(() => parseNewFileBody({ name: "a", mime: "x", size: 1 }), 400);
    expectHttpError(() => parseNewFileBody({ name: "a", mime: "x", size: 1, salt: 1 }), 400);
    expectHttpError(() => parseNewFileBody({ name: "a", mime: "x", size: 1, salt: "!" }), 400);
  });

  it.each([
    { mime: "x", size: 1 },
    { name: "a", size: 1 },
    { name: "a", mime: "x" },
  ])("says what a file must be sent with when %j leaves something out", (file) => {
    expectHttpError(() => parseNewFileBody({ ...file, salt: null }), 400, /name, type and size/);
  });

  it.each(["", 5, "x".repeat(2049)])("rejects name %j", (name) => {
    expectHttpError(() => parseNewFileBody({ name, mime: "text/plain", size: 1, salt: null }), 400);
  });

  it("rejects an overly long mime type", () => {
    expectHttpError(
      () => parseNewFileBody({ name: "a", mime: "x".repeat(201), size: 1, salt: null }),
      400,
    );
  });

  it.each(["a\u0000b", "a\ud800b"])("rejects the file name %j, which can't be stored", (name) => {
    expectHttpError(
      () => parseNewFileBody({ name, mime: "text/plain", size: 1, salt: null }),
      400,
      /^Invalid file name$/,
    );
  });

  it("allows the encryption overhead on top of the 10 MB limit", () => {
    const size = MAX_STORED_FILE_BYTES;
    expect(parseNewFileBody({ name: "a", mime: "x", size, salt: SALT }).size).toBe(size);
  });

  it("says an empty file can't be attached, instead of calling it too big", () => {
    expectHttpError(
      () => parseNewFileBody({ name: "a", mime: "text/plain", size: 0, salt: null }),
      400,
      undefined,
      "emptyFile",
    );
  });

  it("rejects a size past any site's largest file with 413", () => {
    const size = MAX_STORED_FILE_BYTES + 1;
    expectHttpError(
      () => parseNewFileBody({ name: "a", mime: "text/plain", size, salt: null }),
      413,
      undefined,
      "fileTooLarge",
    );
  });

  it.each([-1, 1.5, "10"])("rejects size %j, no size a file has, as a plain 400", (size) => {
    expectHttpError(
      () => parseNewFileBody({ name: "a", mime: "text/plain", size, salt: null }),
      400,
      /size must be a whole number of bytes/,
      undefined,
    );
  });
});

describe("parseFileId", () => {
  it("lower-cases a valid UUID", () => {
    expect(parseFileId("C9B52435-C018-48E4-BEA1-AAF00A420B0F")).toBe(
      "c9b52435-c018-48e4-bea1-aaf00a420b0f",
    );
  });

  it.each([
    "",
    "not-a-uuid",
    "------------------------------------",
    "c9b52435c01848e4bea1aaf00a420b0f",
  ])("rejects %j", (id) => expectHttpError(() => parseFileId(id), 400));
});

describe("parseRealtimeBody", () => {
  it("takes an optional UUID presence key", () => {
    expect(parseRealtimeBody({})).toEqual({});
    const key = "0b6f3c2a-8f1e-4d2b-9c3a-1e2f3a4b5c6d";
    expect(parseRealtimeBody({ presenceKey: key })).toEqual({ presenceKey: key });
  });

  it.each([5, "abc", "0B6F3C2A-8F1E-4D2B-9C3A-1E2F3A4B5C6D"])("rejects %j", (presenceKey) =>
    expectHttpError(() => parseRealtimeBody({ presenceKey }), 400),
  );

  it("takes a device key as two 32-byte base64url coordinates", () => {
    const deviceKey = { x: "a".repeat(43), y: "b".repeat(43) };
    expect(parseRealtimeBody({ deviceKey })).toEqual({ deviceKey });
  });

  it.each([null, 5, { x: "a".repeat(43) }, { x: "a".repeat(43), y: "b+".repeat(22) }])(
    "rejects device key %j",
    (deviceKey) => expectHttpError(() => parseRealtimeBody({ deviceKey }), 400),
  );
});

describe("parseSlug", () => {
  const naming = (name: string) =>
    new Request("http://x", { headers: { [CLIP_NAME_HEADER]: name } });

  it.each([
    ["a valid name, lower-cased", "My-Clip", "my-clip"],
    ["a name as the page percent-encodes it", "my%2Dclip", "my-clip"],
  ])("reads %s from the header", (_case, header, slug) => {
    expect(parseSlug(naming(header))).toBe(slug);
  });

  it.each(["api", "clip"])(
    "takes %j, which the site also serves: a name is never a path",
    (name) => {
      expect(parseSlug(naming(name))).toBe(name);
    },
  );

  it("never reads a name from the path", () => {
    const req = new Request("http://x/api/clip/my-clip");
    expect(() => parseSlug(req)).toThrow(new HttpError(400, `${CLIP_NAME_HEADER} is required`));
  });

  it.each([
    ["a name that isn't valid", "bad%20slug"],
    ["a malformed percent-escape", "%E0%A4%A"],
    ["a name with a dot", "a.b"],
  ])("refuses %s with 400", (_case, header) => {
    expect(() => parseSlug(naming(header))).toThrow(new HttpError(400, "Invalid clip name"));
  });
});

describe("readJson", () => {
  const req = (body: string) => new Request("http://x", { method: "POST", body });

  it("returns the parsed object", async () => {
    expect(await readJson(req('{"a":1}'))).toEqual({ a: 1 });
  });

  it.each(["[1,2]", "null", "42", '"str"'])(
    "reads non-object JSON %s as an empty object",
    async (b) => {
      expect(await readJson(req(b))).toEqual({});
    },
  );

  it("rejects malformed JSON with 400", async () => {
    await expect(readJson(req("{oops"))).rejects.toMatchObject({
      status: 400,
      message: "Invalid JSON body",
    });
  });
});

describe("parseHeader", () => {
  const Short = v.pipe(v.string(), v.maxLength(3, "x-test must be short"));
  const req = (headers: Record<string, string>) => new Request("http://x", { headers });

  it("answers the header parsed, or null when the request sends none", () => {
    expect(parseHeader(req({ "x-test": "abc" }), "x-test", Short)).toBe("abc");
    expect(parseHeader(req({}), "x-test", Short)).toBeNull();
  });

  it("refuses a malformed header with 400, naming its problem", () => {
    expect(() => parseHeader(req({ "x-test": "abcd" }), "x-test", Short)).toThrow(
      new HttpError(400, "x-test must be short"),
    );
  });
});

describe("parseClipRef", () => {
  const AT = "2026-01-01T00:00:00.000Z";
  const req = (headers: Record<string, string>) => new Request("http://x", { headers });

  it("names the clip by the name and the createdAt the request names", () => {
    const ref = parseClipRef(req({ [CLIP_NAME_HEADER]: "My-Clip", [CLIP_CREATED_AT_HEADER]: AT }));
    expect(ref).toEqual({ slug: "my-clip", createdAt: AT });
  });

  it("refuses a change that names no clip with 400", () => {
    expect(() => parseClipRef(req({ [CLIP_NAME_HEADER]: "my-clip" }))).toThrow(
      new HttpError(400, `${CLIP_CREATED_AT_HEADER} is required`),
    );
  });
});
