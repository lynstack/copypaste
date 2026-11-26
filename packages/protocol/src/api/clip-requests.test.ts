import { OPAQUE_MIME } from "@copypaste/core/files";
import {
  KDF_ITERATIONS,
  MAX_FILE_NAME_LENGTH,
  MAX_MIME_LENGTH,
  MAX_STORED_FILE_BYTES,
  MAX_STORED_TEXT_BYTES,
  SITE_LIMIT_BOUNDS,
} from "@copypaste/core/limits";
import { EMPTY_FILE, FILE_TOO_LARGE } from "@copypaste/core/refusals";
import * as v from "valibot";
import { describe, expect, expectTypeOf, it } from "vitest";
import { refusalOfIssue } from "./clip-fields.ts";
import {
  ChangeExpiryRequest,
  isFileId,
  NewFileRequest,
  RevealClipRequest,
  SaveClipRequest,
} from "./clip-requests.ts";

const SALT = "c2FsdHNhbHRzYWx0c2FsdA==";

/** A key check as `sealKeyCheck` makes one: 47 bytes, base64. */
const KEY_CHECK = "A".repeat(64);

/** How a passphrase's key is made, as an encrypted save under one names it. */
const PASSPHRASE = { keyKind: "passphrase", kdfIterations: KDF_ITERATIONS } as const;
describe("SaveClipRequest's salt", () => {
  it.each([
    ["a passphrase's", { keyKind: "passphrase", kdfIterations: KDF_ITERATIONS }],
    ["a link's", { keyKind: "link" }],
  ])("keeps the salt and how %s key is made, of an encrypted save", (_case, key) => {
    const sent = { content: "x", encrypted: true, salt: SALT, keyCheck: KEY_CHECK, ...key };
    expect(v.parse(SaveClipRequest, sent)).toEqual(sent);
  });

  it.each([
    { burnAfterRead: true, salt: SALT },
    { burnAfterRead: true, salt: null },
    { content: "x", encrypted: false, salt: SALT, keyKind: "link" },
    { content: "x", encrypted: false, keyKind: "passphrase", kdfIterations: KDF_ITERATIONS },
  ])("drops a salt sent without encrypted: true, so it changes no key: %j", (sent) => {
    const body = v.parse(SaveClipRequest, sent);
    expect(body).not.toHaveProperty("salt");
    expect(body).not.toHaveProperty("keyKind");
    expect(body).not.toHaveProperty("kdfIterations");
  });
});

describe("SaveClipRequest naming its clip", () => {
  const AT = "2026-01-01T00:00:00.000Z";
  const encrypt = {
    encrypted: true,
    salt: SALT,
    keyCheck: KEY_CHECK,
    keyKind: "passphrase",
    kdfIterations: KDF_ITERATIONS,
    content: "c",
  };

  it.each([
    [
      "burn-after-read on a clip that exists, naming none",
      { burnAfterRead: true, mustExist: true },
      false,
    ],
    ["encryption on a clip that exists, naming none", { ...encrypt, mustExist: true }, false],
    [
      "encryption off on a clip that exists, naming none",
      { encrypted: false, content: "c", mustExist: true },
      false,
    ],
    [
      "burn-after-read on the clip it names, at no setting version",
      { burnAfterRead: true, mustExist: true, baseCreatedAt: AT },
      false,
    ],
    [
      "burn-after-read on the clip it names, at its setting version",
      { burnAfterRead: true, mustExist: true, baseCreatedAt: AT, baseBurnVersion: 0 },
      true,
    ],
    ["encryption on the clip it names", { ...encrypt, mustExist: true, baseCreatedAt: AT }, true],
    ["burn-after-read on a clip it creates", { burnAfterRead: true, content: "c" }, true],
    ["text on a clip that exists, naming none", { content: "c", mustExist: true }, false],
    ["text on the clip it names", { content: "c", mustExist: true, baseCreatedAt: AT }, true],
    ["conditions alone on a clip that exists, naming none", { mustExist: true }, false],
  ])("%s: valid %j", (_, body, valid) => {
    expect(v.safeParse(SaveClipRequest, body).success).toBe(valid);
  });

  it("types each rule of the table, so a body it refuses doesn't compile", () => {
    type At = { baseCreatedAt: string };
    expectTypeOf<{ burnAfterRead: true; mustExist: true }>().not.toExtend<SaveClipRequest>();
    expectTypeOf<{
      encrypted: false;
      content: string;
      mustExist: true;
    }>().not.toExtend<SaveClipRequest>();
    expectTypeOf<{ burnAfterRead: true; mustExist: true } & At>().not.toExtend<SaveClipRequest>();
    expectTypeOf<{ content: string; mustExist: true }>().not.toExtend<SaveClipRequest>();
    expectTypeOf<{ mustExist: true }>().not.toExtend<SaveClipRequest>();
    expectTypeOf<
      { burnAfterRead: true; mustExist: true; baseBurnVersion: number } & At
    >().toExtend<SaveClipRequest>();
    expectTypeOf<{ content: string; mustExist: true } & At>().toExtend<SaveClipRequest>();
    expectTypeOf<{ burnAfterRead: true; content: string }>().toExtend<SaveClipRequest>();
    // Every body the type takes is one the schema reads.
    expectTypeOf<SaveClipRequest>().toExtend<v.InferInput<typeof SaveClipRequest>>();
  });
});

describe("SaveClipRequest's rules between fields", () => {
  const AT = "2026-01-01T00:00:00.000Z";
  const SAVE_ID = "11111111-1111-4111-8111-111111111111";
  const BESIDE = "22222222-2222-4222-8222-222222222222";
  const B64 = "AAAA";
  const update = {
    update: B64,
    mustExist: true,
    baseVersion: 3,
    baseCreatedAt: AT,
    expectSalt: null,
  };

  // [case, body, the first problem it names, or null when valid]
  const CASES: [string, Record<string, unknown>, string | null][] = [
    [
      "encrypted with no salt",
      { content: "c", encrypted: true },
      "A valid salt is required for encrypted clips",
    ],
    [
      "encrypted with a malformed salt",
      { content: "c", encrypted: true, salt: "short", ...PASSPHRASE },
      "A valid salt is required for encrypted clips",
    ],
    [
      "encrypted with no key kind",
      { content: "c", encrypted: true, salt: SALT, kdfIterations: KDF_ITERATIONS },
      "keyKind is required for encrypted clips",
    ],
    [
      "a key kind not in KEY_KINDS",
      { content: "c", encrypted: true, salt: SALT, keyKind: "pin" },
      "keyKind must be one of passphrase, link",
    ],
    [
      "a passphrase's key with no iterations",
      { content: "c", encrypted: true, salt: SALT, keyKind: "passphrase" },
      "kdfIterations is sent with a passphrase's key, and only with it",
    ],
    [
      "a link's key with iterations",
      { content: "c", encrypted: true, salt: SALT, keyKind: "link", kdfIterations: KDF_ITERATIONS },
      "kdfIterations is sent with a passphrase's key, and only with it",
    ],
    [
      "iterations other than the format's",
      {
        ...PASSPHRASE,
        content: "c",
        encrypted: true,
        salt: SALT,
        kdfIterations: KDF_ITERATIONS + 1,
      },
      `kdfIterations must be ${KDF_ITERATIONS}`,
    ],
    [
      "encrypted with no key check",
      { content: "c", encrypted: true, salt: SALT, ...PASSPHRASE },
      "A key check is required for encrypted clips",
    ],
    [
      "encrypted with a malformed key check",
      { content: "c", encrypted: true, salt: SALT, keyCheck: "x", ...PASSPHRASE },
      "keyCheck must be a key check",
    ],
    [
      "encrypted under a link's key",
      { content: "c", encrypted: true, salt: SALT, keyCheck: KEY_CHECK, keyKind: "link" },
      null,
    ],
    ["plain, its key check null", { content: "c", encrypted: false, keyCheck: null }, null],
    ["state without content", { state: B64 }, "state is sent only with content"],
    ["state with content", { content: "c", state: B64 }, null],
    ["an update alone, naming all it needs", update, null],
    ...(
      [
        ["with content", { content: "c" }],
        ["with encrypted", { encrypted: false }],
        ["with burnAfterRead", { burnAfterRead: false }],
        ["that may create", { mustExist: false }],
        ["with no baseVersion", { baseVersion: undefined }],
        ["with no baseCreatedAt", { baseCreatedAt: undefined }],
        ["with no expectSalt", { expectSalt: undefined }],
      ] as const
    ).map(([when, change]): [string, Record<string, unknown>, string] => [
      `an update ${when}`,
      { ...update, ...change },
      "update is sent alone, to a clip that exists, with baseVersion, baseCreatedAt and expectSalt",
    ]),
    [
      "a snapshot alone",
      { content: "c", snapshot: B64 },
      "snapshot is sent only with state or update",
    ],
    ["a snapshot with state", { content: "c", state: B64, snapshot: B64 }, null],
    ["a snapshot with an update", { ...update, snapshot: B64 }, null],
    [
      "besideSaveId with no saveId",
      { content: "c", baseVersion: 2, besideSaveId: BESIDE },
      "besideSaveId is sent only with a text save's saveId and baseVersion",
    ],
    [
      "besideSaveId with no baseVersion",
      { content: "c", saveId: SAVE_ID, besideSaveId: BESIDE },
      "besideSaveId is sent only with a text save's saveId and baseVersion",
    ],
    [
      "besideSaveId with no text",
      { burnAfterRead: true, saveId: SAVE_ID, baseVersion: 2, besideSaveId: BESIDE },
      "besideSaveId is sent only with a text save's saveId and baseVersion",
    ],
    [
      "besideSaveId with a text save",
      { content: "c", saveId: SAVE_ID, baseVersion: 2, besideSaveId: BESIDE },
      null,
    ],
    ["besideSaveId with an update", { ...update, saveId: SAVE_ID, besideSaveId: BESIDE }, null],
    [
      "baseBurnVersion with no burnAfterRead",
      { content: "c", baseBurnVersion: 0 },
      "baseBurnVersion is sent only with burnAfterRead",
    ],
    ["baseBurnVersion with burnAfterRead", { burnAfterRead: true, baseBurnVersion: 0 }, null],
    [
      "state on a clip that exists, with no baseVersion",
      { content: "c", state: B64, mustExist: true, baseCreatedAt: AT },
      "An update with state needs baseVersion",
    ],
    [
      "state on a clip that exists, over its version",
      { content: "c", state: B64, mustExist: true, baseCreatedAt: AT, baseVersion: 1 },
      null,
    ],
  ];

  it.each(CASES)("%s", (_, body, problem) => {
    const parsed = v.safeParse(SaveClipRequest, body);
    expect(parsed.issues?.[0]?.message ?? null).toBe(problem);
  });
});

describe("ChangeExpiryRequest", () => {
  it.each([
    [
      { minutes: 60, baseExpiryVersion: 0 },
      { minutes: 60, baseExpiryVersion: 0 },
    ],
    [
      { ttlMinutes: null, baseExpiryVersion: 2 },
      { ttlMinutes: null, baseExpiryVersion: 2 },
    ],
    [
      { ttlMinutes: 30, baseExpiryVersion: 1 },
      { ttlMinutes: 30, baseExpiryVersion: 1 },
    ],
  ])("takes %j as %j", (body, change) => {
    expect(v.parse(ChangeExpiryRequest, body)).toStrictEqual(change);
  });

  it.each([
    { baseExpiryVersion: 0 },
    { minutes: 60, ttlMinutes: null, baseExpiryVersion: 0 },
    { minutes: 60, ttlMinutes: 30, baseExpiryVersion: 0 },
  ])("refuses %j: one or the other", (body) => {
    expect(v.safeParse(ChangeExpiryRequest, body).issues?.[0]?.message).toBe(
      "Send either minutes or ttlMinutes",
    );
  });

  it.each([{ minutes: 60 }, { ttlMinutes: null }])("refuses %j: no base expiry version", (body) => {
    expect(v.safeParse(ChangeExpiryRequest, body).issues?.[0]?.message).toBe(
      'Invalid key: Expected "baseExpiryVersion" but received undefined',
    );
  });
});

describe("SaveClipRequest's refusals a person can meet", () => {
  it.each([
    ["text past any site's most", { content: "a".repeat(MAX_STORED_TEXT_BYTES + 1) }, "tooLarge"],
    ["text a clip can't store", { content: "a\0b" }, "unstorableText"],
    ["text that isn't a string", { content: 1 }, undefined],
  ])("%s: %s", (_, body, refusal) => {
    const issue = v.safeParse(SaveClipRequest, body, { abortEarly: true }).issues?.[0];
    expect(issue && refusalOfIssue(issue)).toBe(refusal);
  });
});

describe("NewFileRequest", () => {
  const file = { name: "a.txt", mime: "text/plain", size: 10, salt: null };

  it("records a file of no type as opaque bytes", () => {
    expect(v.parse(NewFileRequest, { ...file, mime: "" })).toStrictEqual({
      ...file,
      mime: OPAQUE_MIME,
    });
  });

  // [case, change, the first problem it names, or null when valid, and the refusal it stands for]
  const SIZE_INVALID = "size must be a whole number of bytes";
  it.each([
    ["an empty file", { size: 0 }, EMPTY_FILE, "emptyFile"],
    [
      "a file past the stored limit",
      { size: MAX_STORED_FILE_BYTES + 1 },
      FILE_TOO_LARGE,
      "fileTooLarge",
    ],
    ["a file at the stored limit", { size: MAX_STORED_FILE_BYTES }, null, undefined],
    ["a part of a byte", { size: 1.5 }, SIZE_INVALID, undefined],
    ["a size below none", { size: -1 }, SIZE_INVALID, undefined],
    ["a size that isn't a number", { size: "10" }, SIZE_INVALID, undefined],
    ["no name", { name: "" }, "Invalid file name", undefined],
    ["a name a clip can't store", { name: "a\0b" }, "Invalid file name", undefined],
    ["a malformed salt", { salt: "short" }, "Invalid salt", undefined],
  ])("%s", (_, change, problem, refusal) => {
    const parsed = v.safeParse(NewFileRequest, { ...file, ...change }, { abortEarly: true });
    const issue = parsed.issues?.[0];
    expect(issue?.message ?? null).toBe(problem);
    expect(issue && refusalOfIssue(issue)).toBe(refusal);
  });

  it("names what to send when the body is no object", () => {
    expect(v.safeParse(NewFileRequest, "file").issues?.[0]?.message).toBe(
      "Send the file's name, type and size.",
    );
  });
});

describe("RevealClipRequest", () => {
  it.each([
    ["a salt", SALT],
    ["null, for a plain clip", null],
  ])("takes the key the passphrase was checked against: %s", (_, expectSalt) => {
    expect(v.parse(RevealClipRequest, { expectSalt })).toEqual({ expectSalt });
  });

  it.each([
    ["no body", null, "Send expectSalt."],
    ["no expectSalt", {}, "Send expectSalt."],
    [
      "one that is no salt",
      { expectSalt: "not a salt" },
      "expectSalt must be a valid salt or null",
    ],
  ])("refuses %s, saying what to send", (_, body, message) => {
    expect(v.safeParse(RevealClipRequest, body).issues?.[0]?.message).toBe(message);
  });
});

it("knows a file id by a lower-case UUID only", () => {
  expect(isFileId("11111111-1111-4111-8111-111111111111")).toBe(true);
  expect(isFileId("11111111-1111-4111-8111-11111111111A")).toBe(false);
  expect(isFileId("file")).toBe(false);
});

describe("each field's own problem, named for the person who sent it", () => {
  const TTL = `ttlMinutes must be between 1 and ${SITE_LIMIT_BOUNDS.lifetimeMinutes.max}, or null`;
  it.each([
    [SaveClipRequest, { content: 1 }, "content must be a string"],
    [SaveClipRequest, { content: "c", state: 1 }, "state must be base64"],
    [SaveClipRequest, { update: 1 }, "update must be base64"],
    [SaveClipRequest, { encrypted: "yes" }, "encrypted must be a boolean"],
    [SaveClipRequest, { salt: 1 }, "salt must be a string or null"],
    [SaveClipRequest, { burnAfterRead: "yes" }, "burnAfterRead must be a boolean"],
    [SaveClipRequest, { createOnly: "yes" }, "createOnly must be a boolean"],
    [SaveClipRequest, { mustExist: "yes" }, "mustExist must be a boolean"],
    [SaveClipRequest, { expectSalt: "short" }, "expectSalt must be a valid salt or null"],
    [SaveClipRequest, { baseVersion: 0 }, "baseVersion must be a positive integer"],
    [SaveClipRequest, { baseCreatedAt: "today" }, "baseCreatedAt must be a timestamp"],
    [SaveClipRequest, { baseBurnVersion: -1 }, "baseBurnVersion must be a whole number, 0 or more"],
    [SaveClipRequest, { saveId: "save" }, "saveId must be a UUID"],
    [SaveClipRequest, { besideSaveId: "save" }, "besideSaveId must be a UUID"],
    [SaveClipRequest, { ttlMinutes: 0 }, TTL],
    [SaveClipRequest, { ttlMinutes: SITE_LIMIT_BOUNDS.lifetimeMinutes.max + 1 }, TTL],
    [
      SaveClipRequest,
      { burnAfterRead: true, mustExist: true },
      "A change to a clip that exists needs baseCreatedAt",
    ],
    [
      SaveClipRequest,
      { burnAfterRead: true, mustExist: true, baseCreatedAt: "2026-01-01T00:00:00.000Z" },
      "A change of burnAfterRead to a clip that exists needs baseBurnVersion",
    ],
    [ChangeExpiryRequest, { minutes: 0 }, "minutes must be a positive integer"],
    [ChangeExpiryRequest, { ttlMinutes: 0 }, TTL],
    [ChangeExpiryRequest, { ttlMinutes: SITE_LIMIT_BOUNDS.lifetimeMinutes.max + 1 }, TTL],
    [
      ChangeExpiryRequest,
      { ttlMinutes: null, baseExpiryVersion: -1 },
      "baseExpiryVersion must be a whole number, 0 or more",
    ],
    [NewFileRequest, { name: 1, mime: "", size: 1, salt: null }, "Invalid file name"],
    [
      NewFileRequest,
      { name: "a".repeat(MAX_FILE_NAME_LENGTH + 1), mime: "", size: 1, salt: null },
      "Invalid file name",
    ],
    [NewFileRequest, { name: "a", mime: 1, size: 1, salt: null }, "Invalid mime type"],
    [
      NewFileRequest,
      { name: "a", mime: "a".repeat(MAX_MIME_LENGTH + 1), size: 1, salt: null },
      "Invalid mime type",
    ],
  ] as const)("%#: %j is refused with %j", (schema, body, problem) => {
    expect(v.safeParse(schema, body).issues?.[0]?.message).toBe(problem);
  });

  it("takes a file name and type at their longest", () => {
    const body = {
      name: "a".repeat(MAX_FILE_NAME_LENGTH),
      mime: "a".repeat(MAX_MIME_LENGTH),
      size: 1,
      salt: null,
    };
    expect(v.safeParse(NewFileRequest, body).success).toBe(true);
  });
});
