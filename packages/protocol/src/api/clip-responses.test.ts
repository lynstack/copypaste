import { MAX_CLIP_LINKS } from "@copypaste/core/limits";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  CatchUp,
  ClipAppendResponse,
  ClipGetResponse,
  ClipKeyResponse,
  ClipMeta,
  ClipRevealResponse,
  ClipPayload,
  ClipSaveResponse,
  ClipLocked,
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
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "../../cases/index.ts";

describe("ClipPayload", () => {
  const clip = {
    slug: "my-clip",
    content: "hello",
    encrypted: false,
    keyId: null,
    keySlots: [],
    burnAfterRead: false,
    version: 1,
    burnVersion: 0,
    expiryVersion: 0,
    keptDays: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    isOwner: false,
    pendingEntries: 0,
    files: [],
    channel: "0123456789abcdef",
    links: [],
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
  wrappedKey: null,
  url: "u",
};
const META = {
  slug: "my-clip",
  encrypted: false,
  keyId: null,
  keySlots: [],
  burnAfterRead: false,
  version: 2,
  burnVersion: 0,
  expiryVersion: 1,
  createdAt: AT,
  updatedAt: AT,
  expiresAt: null,
  keptDays: 7,
  isOwner: true,
  pendingEntries: 0,
  files: [FILE],
  channel: "0123456789abcdef",
  links: [{ linkId: "66666666-6666-4666-8666-000000000001", kind: "read" }],
};
/** An encrypted clip: its key id, its slots, its files' keys wrapped. */
const ENCRYPTED = {
  ...META,
  encrypted: true,
  keyId: "s",
  keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
  files: [{ ...FILE, wrappedKey: SAVE_CASE.wrappedKey }],
};
const PAYLOAD = { ...META, content: "hello", state: null, updates: [] };
const SEALED = {
  slug: "my-clip",
  sealed: true,
  encrypted: false,
  createdAt: AT,
  version: 1,
  expiresAt: AT,
  keyId: null,
};
const SEALED_ENCRYPTED = {
  ...SEALED,
  encrypted: true,
  keyId: "s",
  keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
};
const LOCKED = {
  slug: "my-clip",
  locked: true,
  createdAt: AT,
  version: 1,
  expiresAt: AT,
  keyId: "s",
  keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
};
const MOVED = { createdAt: AT, version: 3 };
const CATCH_UP = { version: 3, createdAt: AT, snapshot: "AA==", updates: ["AQ=="] };

/** Each response a client checks, as the server sends it. */
const ANSWERS: [string, v.GenericSchema, Record<string, unknown>][] = [
  ["ClipMeta", ClipMeta, META],
  ["ClipSealed", ClipSealed, SEALED],
  ["ClipSealed, encrypted", ClipSealed, SEALED_ENCRYPTED],
  ["ClipMeta, encrypted", ClipMeta, ENCRYPTED],
  ["ClipGetResponse, sealed", ClipGetResponse, { clip: SEALED }],
  ["ClipGetResponse, whole", ClipGetResponse, { clip: PAYLOAD }],
  ["ClipRevealResponse", ClipRevealResponse, { clip: PAYLOAD, burned: true }],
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
  ["ClipKeyResponse", ClipKeyResponse, { clip: ENCRYPTED }],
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
  ["an encrypted sealed clip with no key id", ClipSealed, { ...SEALED_ENCRYPTED, keyId: null }],
  ["a plain sealed clip with a key id", ClipSealed, { ...SEALED, keyId: "s" }],
  ["a locked clip that isn't", ClipLocked, { ...LOCKED, locked: false }],
  ["a locked clip with no key id", ClipLocked, { ...LOCKED, keyId: null }],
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
  ["a link named by no uuid", ClipMeta, { ...META, links: [{ linkId: "l", kind: "read" }] }],
  [
    "more links than a clip holds",
    ClipMeta,
    { ...META, links: Array.from({ length: MAX_CLIP_LINKS + 1 }, () => META.links[0]) },
  ],
  ["no days kept", ClipMeta, { ...META, keptDays: 0 }],
  ["days kept in part", ClipMeta, { ...META, keptDays: 1.5 }],
  ["a log with no counts", ClipAppendResponse, { created: false, clip: META, missed: [], log: {} }],
  ["a file with no id", ClipMeta, { ...META, files: [{ ...FILE, id: undefined }] }],
] as const)("refuses %s", (_, schema, answer) => {
  expect(v.is(schema, answer)).toBe(false);
});
