import {
  MAX_LINK_SLOTS,
  SEALED_LINK_SECRET_LENGTH,
  WRAPPED_KEY_LENGTH,
  MAX_CLIP_LINKS,
} from "@copypaste/core/limits";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { AddKeySlotRequest, RekeyClipRequest } from "./clip-key-requests.ts";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "../../cases/index.ts";

const problem = (schema: v.GenericSchema, value: unknown) =>
  v.safeParse(schema, value, { abortEarly: true }).issues?.[0]?.message ?? null;

describe("AddKeySlotRequest", () => {
  const adding = { expectKeyId: SAVE_CASE.keyId, slot: LINK_SLOT };

  // [case, body, the first problem it names, or null when valid]
  it.each([
    ["a link's slot", adding, null],
    ["a passphrase's slot", { ...adding, slot: PASSPHRASE_SLOT }, null],
    ["no key id", { slot: LINK_SLOT }, "Send expectKeyId and slot."],
    [
      "a key id of a plain clip",
      { ...adding, expectKeyId: null },
      "expectKeyId must be a valid key id",
    ],
    ["no slot", { expectKeyId: SAVE_CASE.keyId }, "Send expectKeyId and slot."],
    [
      "a slot of another kind",
      { ...adding, slot: { ...LINK_SLOT, kind: "pin" } },
      "kind must be passphrase or link",
    ],
    ["no object", "slot", "Send expectKeyId and slot."],
  ])("%s", (_, body, message) => {
    expect(problem(AddKeySlotRequest, body)).toBe(message);
  });
});

describe("RekeyClipRequest", () => {
  const FILE_ID = "22222222-2222-4222-8222-222222222222";
  const key = {
    keyId: SAVE_CASE.newKeyId,
    keyProof: SAVE_CASE.keyProof,
    keySlots: [PASSPHRASE_SLOT],
    fileKeys: { [FILE_ID]: SAVE_CASE.wrappedKey },
    entryKey: SAVE_CASE.entryKey,
  };
  const rekeying = {
    baseVersion: 3,
    expectKeyId: SAVE_CASE.keyId,
    expectSlotIds: [PASSPHRASE_SLOT.slotId],
    key,
    content: "c2VhbGVk",
    saveId: SAVE_CASE.saveId,
    links: [],
  };
  const TOKEN = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
  /** A read-only link under a key: its secret sealed, beside its read slot. */
  const sealedRead = {
    linkId: "66666666-6666-4666-8666-666666666666",
    kind: "read",
    token: TOKEN,
    secret: `${"B".repeat(SEALED_LINK_SECRET_LENGTH - 2)}==`,
    readSlot: `${"C".repeat(WRAPPED_KEY_LENGTH - 2)}==`,
    entryKeyMac: null,
  };
  const plainRead = {
    linkId: "66666666-6666-4666-8666-666666666666",
    kind: "read",
    token: TOKEN,
    secret: "AbC_-9xyzXYZ0123456789",
    readSlot: null,
    entryKeyMac: null,
  };

  // [case, change, the first problem it names, or null when valid]
  it.each([
    ["a new key", {}, null],
    ["a new key of no files", { key: { ...key, fileKeys: {} } }, null],
    ["a plain clip keyed", { expectKeyId: null, expectSlotIds: [] }, null],
    ["no slots named", { expectSlotIds: undefined }, "expectSlotIds must be slot ids"],
    ["a slot named by no id", { expectSlotIds: ["slot"] }, "expectSlotIds must be slot ids"],
    [
      "as many slots named as a clip holds",
      { expectSlotIds: Array.from({ length: 1 + MAX_LINK_SLOTS }, () => PASSPHRASE_SLOT.slotId) },
      null,
    ],
    [
      "more slots named than a clip holds",
      { expectSlotIds: Array.from({ length: 2 + MAX_LINK_SLOTS }, () => PASSPHRASE_SLOT.slotId) },
      "expectSlotIds names more slots than a clip holds",
    ],
    [
      "slots named of a plain clip",
      { expectKeyId: null, expectSlotIds: [PASSPHRASE_SLOT.slotId] },
      "A plain clip has no slots",
    ],
    ["a key turned plain", { key: null }, null],
    ["a new key with its links", { links: [sealedRead] }, null],
    ["a key turned plain with its links", { key: null, links: [plainRead] }, null],
    ["no links", { links: undefined }, "links must be the clip's new links"],
    [
      "a new key's link as written",
      { links: [plainRead] },
      "Each new link takes the new key's form",
    ],
    [
      "a plain clip's link sealed",
      { key: null, links: [sealedRead] },
      "Each new link takes the new key's form",
    ],
    [
      "more links than a clip holds",
      { links: Array.from({ length: MAX_CLIP_LINKS + 1 }, () => sealedRead) },
      "links names more links than a clip holds",
    ],
    [
      "two links of one id",
      {
        links: [
          sealedRead,
          { ...sealedRead, kind: "write", readSlot: null, entryKeyMac: SAVE_CASE.entryKeyMac },
        ],
      },
      "links must name each link id once",
    ],
    ["with a state and its snapshot", { state: "AAAA", snapshot: "AQID" }, null],
    [
      "a key without its proof",
      { key: { ...key, keyProof: undefined } },
      "key.keyProof must be a key proof",
    ],
    ["a key without slots", { key: { ...key, keySlots: [] } }, "keySlots must hold a slot"],
    [
      "a key without file keys",
      { key: { ...key, fileKeys: undefined } },
      "fileKeys must map file ids to wrapped keys",
    ],
    [
      "a new key under the clip's key id",
      { key: { ...key, keyId: SAVE_CASE.keyId } },
      "A new key takes a new key id",
    ],
    ["a snapshot without a state", { snapshot: "AQID" }, "snapshot is sent only with state"],
    [
      "a file key of no file id",
      { key: { ...key, fileKeys: { notes: SAVE_CASE.wrappedKey } } },
      "fileKeys must be keyed by file id",
    ],
    [
      "a file key cut short",
      { key: { ...key, fileKeys: { [FILE_ID]: "AAAA" } } },
      `fileKeys must be ${SAVE_CASE.wrappedKey.length} characters of base64`,
    ],
    ["no text", { content: undefined }, "content must be a string"],
    ["a key of no object", { key: "key" }, "key must be the new key, or null"],
    ["text that isn't a string", { content: 1 }, "content must be a string"],
    ["no version", { baseVersion: 0 }, "baseVersion must be a positive integer"],
    [
      "a malformed proof",
      { key: { ...key, keyProof: "proof" } },
      "key.keyProof must be a key proof",
    ],
  ])("%s", (_, change, message) => {
    expect(problem(RekeyClipRequest, { ...rekeying, ...change })).toBe(message);
  });

  it("names what to send when the body is no object", () => {
    expect(problem(RekeyClipRequest, "key")).toBe(
      "Send the new key, the whole text and the new links.",
    );
  });
});
