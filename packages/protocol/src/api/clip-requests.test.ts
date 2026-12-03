import { OPAQUE_MIME } from "@copypaste/core/files";
import {
  ENTRY_PUBLIC_KEY_LENGTH,
  MAX_FILE_NAME_LENGTH,
  MAX_MIME_LENGTH,
  MAX_STORED_FILE_BYTES,
  MAX_STORED_TEXT_BYTES,
  SITE_LIMIT_BOUNDS,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import { EMPTY_FILE, FILE_TOO_LARGE } from "@copypaste/core/refusals";
import * as v from "valibot";
import { describe, expect, expectTypeOf, it } from "vitest";
import { refusalOfIssue } from "./clip-fields.ts";
import {
  changesBurnAlone,
  ChangeExpiryRequest,
  isFileId,
  NewFileRequest,
  RevealClipRequest,
  SaveClipRequest,
} from "./clip-requests.ts";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "../../cases/index.ts";

const KEY_ID = "c2FsdHNhbHRzYWx0c2FsdA==";

/** The create of an encrypted clip, as a device sends it. */
const ENCRYPTED = {
  content: "c",
  encrypted: true,
  keyId: KEY_ID,
  keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
  keyProof: SAVE_CASE.keyProof,
  entryKey: SAVE_CASE.entryKey,
  createOnly: true,
};

describe("SaveClipRequest's key id", () => {
  it("keeps the key id of an encrypted clip's create", () => {
    expect(v.parse(SaveClipRequest, ENCRYPTED)).toEqual(ENCRYPTED);
  });

  it.each([
    { burnAfterRead: true, keyId: KEY_ID },
    { burnAfterRead: true, keyId: null },
    { content: "x", encrypted: false, keyId: KEY_ID },
  ])("drops a key id sent without encrypted: true, so it names no key: %j", (sent) => {
    expect(v.parse(SaveClipRequest, sent)).not.toHaveProperty("keyId");
  });
});

describe("SaveClipRequest naming its clip", () => {
  const AT = "2026-01-01T00:00:00.000Z";

  it.each([
    [
      "burn-after-read on a clip that exists, naming none",
      { burnAfterRead: true, mustExist: true },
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
    expectTypeOf<
      { encrypted: false; content: string; mustExist: true } & At
    >().not.toExtend<SaveClipRequest>();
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
    expectKeyId: null,
  };

  // [case, body, the first problem it names, or null when valid]
  const CASES: [string, Record<string, unknown>, string | null][] = [
    [
      "encrypted with no key id",
      { ...ENCRYPTED, keyId: undefined },
      "A valid key id is required for encrypted clips",
    ],
    [
      "encrypted with a malformed key id",
      { ...ENCRYPTED, keyId: "short" },
      "A valid key id is required for encrypted clips",
    ],
    ["plain", { content: "c", encrypted: false }, null],
    ["the create of an encrypted clip", ENCRYPTED, null],
    ["one opened by a link's slot alone", { ...ENCRYPTED, keySlots: [LINK_SLOT] }, null],
    ["one that may find the name taken", { ...ENCRYPTED, createOnly: false }, null],
    [
      "slots without the key's proof",
      { ...ENCRYPTED, keyProof: undefined },
      "keySlots, keyProof and entryKey are sent together",
    ],
    [
      "a key's proof without slots",
      { ...ENCRYPTED, keySlots: undefined },
      "keySlots, keyProof and entryKey are sent together",
    ],
    [
      "slots without the key's entry key pair",
      { ...ENCRYPTED, entryKey: undefined },
      "keySlots, keyProof and entryKey are sent together",
    ],
    [
      "an entry key pair that isn't one",
      { ...ENCRYPTED, entryKey: { ...SAVE_CASE.entryKey, publicKey: "short" } },
      `entryKey.publicKey must be ${ENTRY_PUBLIC_KEY_LENGTH} characters of base64`,
    ],
    [
      "encrypted without slots",
      { ...ENCRYPTED, keySlots: undefined, keyProof: undefined, entryKey: undefined },
      "An encrypted clip is created with its keySlots, keyProof and entryKey",
    ],
    [
      "slots to a plain clip",
      { ...ENCRYPTED, encrypted: false },
      "An encrypted clip is created with its keySlots, keyProof and entryKey",
    ],
    [
      "slots to a clip that must exist",
      { ...ENCRYPTED, createOnly: undefined, mustExist: true, baseCreatedAt: AT },
      "encrypted is sent only to create a clip",
    ],
    [
      "encryption turned off on a clip that exists",
      { content: "c", encrypted: false, mustExist: true, baseCreatedAt: AT },
      "encrypted is sent only to create a clip",
    ],
    ["state without content", { state: B64 }, "state is sent only with content"],
    ["state with content", { content: "c", state: B64 }, null],
    ["an update alone, naming all it needs", update, null],
    ...(
      [
        ["with content", { content: "c" }],
        ["with burnAfterRead", { burnAfterRead: false }],
        ["that may create", { mustExist: false }],
        ["with no baseVersion", { baseVersion: undefined }],
        ["with no baseCreatedAt", { baseCreatedAt: undefined }],
        ["with no expectKeyId", { expectKeyId: undefined }],
      ] as const
    ).map(([when, change]): [string, Record<string, unknown>, string] => [
      `an update ${when}`,
      { ...update, ...change },
      "update is sent alone, to a clip that exists, with baseVersion, baseCreatedAt and expectKeyId",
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

describe("changesBurnAlone", () => {
  // [case, body, whether it changes burn-after-read alone]
  it.each<[string, Parameters<typeof changesBurnAlone>[0], boolean]>([
    ["burn-after-read alone", { burnAfterRead: true }, true],
    ["burn-after-read with text", { burnAfterRead: true, content: "c" }, false],
    ["burn-after-read with an update", { burnAfterRead: false, update: "AAAA" }, false],
    ["burn-after-read with encryption", { burnAfterRead: true, encrypted: false }, false],
    ["burn-after-read with a key id", { burnAfterRead: true, keyId: KEY_ID }, false],
    ["text alone", { content: "c" }, false],
    ["nothing", {}, false],
  ])("%s: %s", (_, body, alone) => {
    expect(changesBurnAlone(body)).toBe(alone);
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
  const file = { name: "a.txt", mime: "text/plain", size: 10, keyId: null };

  it("records a file of no type as opaque bytes, and with no wrapped key as with none", () => {
    expect(v.parse(NewFileRequest, { ...file, mime: "" })).toStrictEqual({
      ...file,
      mime: OPAQUE_MIME,
      wrappedKey: null,
    });
  });

  it("takes a file's key wrapped under the clip's", () => {
    const wrapped = { ...file, keyId: KEY_ID, wrappedKey: SAVE_CASE.wrappedKey };
    expect(v.parse(NewFileRequest, wrapped)).toStrictEqual(wrapped);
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
    ["a malformed key id", { keyId: "short" }, "Invalid key id", undefined],
    [
      "a key id without a wrapped key",
      { keyId: KEY_ID },
      "wrappedKey is sent with a keyId, and only with one",
      undefined,
    ],
    [
      "a wrapped key without a key id",
      { wrappedKey: SAVE_CASE.wrappedKey },
      "wrappedKey is sent with a keyId, and only with one",
      undefined,
    ],
    [
      "a wrapped key cut short",
      { wrappedKey: SAVE_CASE.wrappedKey.slice(1) },
      `wrappedKey must be ${WRAPPED_KEY_LENGTH} characters of base64`,
      undefined,
    ],
    [
      "a wrapped key outside base64",
      { wrappedKey: `${SAVE_CASE.wrappedKey.slice(1)}.` },
      `wrappedKey must be ${WRAPPED_KEY_LENGTH} characters of base64`,
      undefined,
    ],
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
    ["a key id", KEY_ID],
    ["null, for a plain clip", null],
  ])("takes the key the passphrase was checked against: %s", (_, expectKeyId) => {
    expect(v.parse(RevealClipRequest, { expectKeyId })).toEqual({ expectKeyId });
  });

  it.each([
    ["no body", null, "Send expectKeyId."],
    ["no expectKeyId", {}, "Send expectKeyId."],
    [
      "one that is no key id",
      { expectKeyId: "not a key id" },
      "expectKeyId must be a valid key id or null",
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
    [SaveClipRequest, { keyId: 1 }, "keyId must be a string or null"],
    [SaveClipRequest, { burnAfterRead: "yes" }, "burnAfterRead must be a boolean"],
    [SaveClipRequest, { createOnly: "yes" }, "createOnly must be a boolean"],
    [SaveClipRequest, { mustExist: "yes" }, "mustExist must be a boolean"],
    [SaveClipRequest, { expectKeyId: "short" }, "expectKeyId must be a valid key id or null"],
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
    [NewFileRequest, { name: 1, mime: "", size: 1, keyId: null }, "Invalid file name"],
    [
      NewFileRequest,
      { name: "a".repeat(MAX_FILE_NAME_LENGTH + 1), mime: "", size: 1, keyId: null },
      "Invalid file name",
    ],
    [NewFileRequest, { name: "a", mime: 1, size: 1, keyId: null }, "Invalid mime type"],
    [
      NewFileRequest,
      { name: "a", mime: "a".repeat(MAX_MIME_LENGTH + 1), size: 1, keyId: null },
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
      keyId: null,
    };
    expect(v.safeParse(NewFileRequest, body).success).toBe(true);
  });
});
