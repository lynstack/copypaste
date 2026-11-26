import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  CatchUp,
  ClipAppendResponse,
  ClipGetResponse,
  ClipMeta,
  ClipOpenResponse,
  ClipPayload,
  ClipSaveResponse,
  ClipSealed,
  ExpiryResponse,
  FileResponse,
  FileUrlResponse,
  MovedClip,
  NewFileResponse,
  OkResponse,
  RemovedFileResponse,
  StaleRefusal,
} from "./clip-responses.ts";

describe("ClipPayload", () => {
  const clip = {
    slug: "my-clip",
    content: "hello",
    encrypted: false,
    salt: null,
    keyKind: null,
    kdfIterations: null,
    burnAfterRead: false,
    version: 1,
    burnVersion: 0,
    expiryVersion: 0,
    keptDays: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    isOwner: false,
    files: [],
  };

  it("takes a clip only with its state, null for none, and the updates past it", () => {
    expect(v.is(ClipPayload, clip)).toBe(false);
    expect(v.is(ClipPayload, { ...clip, state: null })).toBe(false);
    const read = v.parse(ClipPayload, { ...clip, state: "AQID", updates: ["BAU="] });
    expect(read).toMatchObject({ state: "AQID", updates: ["BAU="] });
    expect(v.parse(ClipPayload, { ...clip, state: null, updates: [] }).state).toBeNull();
  });
});

const AT = "2026-01-01T00:00:00.000Z";
const FILE = {
  id: "f",
  name: "a.txt",
  mime: "text/plain",
  size: 3,
  createdAt: AT,
  expiresAt: AT,
  url: "u",
};
const META = {
  slug: "my-clip",
  encrypted: false,
  salt: null,
  keyKind: null,
  kdfIterations: null,
  burnAfterRead: false,
  version: 2,
  burnVersion: 0,
  expiryVersion: 1,
  createdAt: AT,
  updatedAt: AT,
  expiresAt: null,
  keptDays: 7,
  isOwner: true,
  files: [FILE],
};
const PAYLOAD = { ...META, content: "hello", state: null, updates: [] };
const SEALED = {
  slug: "my-clip",
  sealed: true,
  encrypted: false,
  createdAt: AT,
  expiresAt: AT,
  salt: null,
  keyKind: null,
  kdfIterations: null,
  keyCheck: null,
};
const SEALED_ENCRYPTED = {
  ...SEALED,
  encrypted: true,
  salt: "s",
  keyCheck: "k",
  keyKind: "passphrase",
  kdfIterations: 600_000,
};
const SEALED_UNDER_LINK = { ...SEALED_ENCRYPTED, keyKind: "link", kdfIterations: null };
const MOVED = { createdAt: AT, version: 3 };
const CATCH_UP = { version: 3, createdAt: AT, snapshot: "AA==", updates: ["AQ=="] };

/** Each answer a client checks, as the server sends it. */
const ANSWERS: [string, v.GenericSchema, Record<string, unknown>][] = [
  ["ClipMeta", ClipMeta, META],
  ["ClipSealed", ClipSealed, SEALED],
  ["ClipSealed, encrypted", ClipSealed, SEALED_ENCRYPTED],
  ["ClipSealed, under a link's key", ClipSealed, SEALED_UNDER_LINK],
  [
    "ClipMeta, under a link's key",
    ClipMeta,
    { ...META, encrypted: true, salt: "s", keyKind: "link", kdfIterations: null },
  ],
  ["ClipGetResponse, sealed", ClipGetResponse, { clip: SEALED }],
  ["ClipGetResponse, whole", ClipGetResponse, { clip: PAYLOAD }],
  ["ClipOpenResponse", ClipOpenResponse, { clip: PAYLOAD, burned: true }],
  [
    "ClipSaveResponse, created",
    ClipSaveResponse,
    { created: true, clip: PAYLOAD, ownerToken: "o" },
  ],
  ["ClipSaveResponse, updated", ClipSaveResponse, { created: false, clip: META, replayed: true }],
  [
    "ClipAppendResponse",
    ClipAppendResponse,
    { created: false, clip: META, missed: ["AQ=="], log: { updates: 1, bytes: 2 } },
  ],
  ["CatchUp", CatchUp, CATCH_UP],
  ["StaleRefusal", StaleRefusal, { catchUp: CATCH_UP }],
  ["ExpiryResponse", ExpiryResponse, { clip: META }],
  ["OkResponse", OkResponse, { ok: true }],
  ["FileUrlResponse", FileUrlResponse, { url: "u" }],
  [
    "NewFileResponse",
    NewFileResponse,
    { fileId: "f", uploadUrl: "u", uploadHeaders: { "content-type": "text/plain" } },
  ],
  ["MovedClip", MovedClip, MOVED],
  ["FileResponse", FileResponse, { file: FILE, clip: MOVED }],
  ["RemovedFileResponse", RemovedFileResponse, { ok: true, clip: MOVED }],
];

describe.each(ANSWERS)("%s", (_, schema, answer) => {
  it("takes the answer whole", () => {
    expect(v.parse(schema, answer)).toStrictEqual(answer);
  });

  it.each(Object.keys(answer))("refuses it with %s missing or of another kind", (key) => {
    const { [key]: _value, ...rest } = answer;
    const optional = key === "replayed" || key === "catchUp";
    expect(v.is(schema, rest)).toBe(optional);
    expect(v.is(schema, { ...answer, [key]: Symbol(key) })).toBe(false);
  });
});

it.each([
  ["a sealed clip that isn't", ClipSealed, { ...SEALED, sealed: false }],
  [
    "an encrypted sealed clip without its key check",
    ClipSealed,
    { ...SEALED_ENCRYPTED, keyCheck: null },
  ],
  ["a plain sealed clip with a key check", ClipSealed, { ...SEALED, keyCheck: "k" }],
  ["a plain sealed clip with a key kind", ClipSealed, { ...SEALED, keyKind: "link" }],
  [
    "a passphrase's sealed clip without its count",
    ClipSealed,
    { ...SEALED_ENCRYPTED, kdfIterations: null },
  ],
  [
    "a link's sealed clip with a count",
    ClipSealed,
    { ...SEALED_UNDER_LINK, kdfIterations: 600_000 },
  ],
  ["a key kind not in KEY_KINDS", ClipMeta, { ...META, keyKind: "pin" }],
  [
    "a save answered as created with only the meta",
    ClipSaveResponse,
    { created: true, clip: META },
  ],
  [
    "an append answered as created",
    ClipAppendResponse,
    { created: true, clip: META, missed: [], log: { updates: 0, bytes: 0 } },
  ],
  ["a replay marked false", ClipSaveResponse, { created: false, clip: META, replayed: false }],
  ["a negative setting version", ClipMeta, { ...META, burnVersion: -1 }],
  ["a fractional setting version", ClipMeta, { ...META, expiryVersion: 0.5 }],
  ["no days kept", ClipMeta, { ...META, keptDays: 0 }],
  ["days kept in part", ClipMeta, { ...META, keptDays: 1.5 }],
  ["a log with no counts", ClipAppendResponse, { created: false, clip: META, missed: [], log: {} }],
  ["a file with no id", ClipMeta, { ...META, files: [{ ...FILE, id: undefined }] }],
] as const)("refuses %s", (_, schema, answer) => {
  expect(v.is(schema, answer)).toBe(false);
});
