import type { RefusalCode } from "@copypaste/core/refusals";
import type * as v from "valibot";
import type { SaveClipRequest } from "../src/api/index.ts";

/** The clip a save case finds under the name, and whether its requester created it. */
export type SaveCaseClip = {
  version: number;
  owner: boolean;
  burnAfterRead?: boolean;
  burnVersion?: number;
  /** Encrypted under `SAVE_CASE.salt`, a passphrase's key at `SAVE_CASE.kdfIterations`. */
  encrypted?: boolean;
  /** Files attached, pending ones included. */
  files?: number;
};

/** The values a case's body names: the clip's own, and another clip's or key's. */
export const SAVE_CASE = {
  createdAt: "2026-01-01T00:00:00.000Z",
  otherCreatedAt: "2025-12-30T00:00:00.000Z",
  salt: "c2FsdHNhbHRzYWx0c2FsdA==",
  newSalt: "bmV3c2FsdG5ld3NhbHRuZQ==",
  saveId: "33333333-3333-4333-8333-333333333333",
  keyKind: "passphrase",
  kdfIterations: 600_000,
  /** A key check as `sealKeyCheck` makes one: 47 bytes, base64. */
  keyCheck: "a2V5Y2hlY2trZXljaGVja2tleWNoZWNra2V5Y2hlY2trZXljaGVja2tleWNoZWNr",
} as const;

/** What the server answers: the save taken, a refusal by its code, or a body it can't take. */
export type SaveCaseOutcome = "saved" | "invalid" | RefusalCode;

export type SaveCase = {
  when: string;
  clip: SaveCaseClip | null;
  /** As the route reads it, before its checks between fields: some cases send one they refuse. */
  body: v.InferInput<typeof SaveClipRequest>;
  outcome: SaveCaseOutcome;
};

const { createdAt, otherCreatedAt, salt, newSalt, saveId, keyKind, kdfIterations, keyCheck } =
  SAVE_CASE;
/** A text save typed on the clip at version 3, under no key. */
const text = {
  content: "x",
  baseVersion: 3,
  baseCreatedAt: createdAt,
  mustExist: true,
  expectSalt: null,
  saveId,
} as const;
const turnBurnOn = {
  burnAfterRead: true,
  mustExist: true,
  baseCreatedAt: createdAt,
  baseBurnVersion: 0,
} as const;
const turnEncryptionOn = {
  content: "enc",
  encrypted: true,
  salt: newSalt,
  keyCheck,
  keyKind,
  kdfIterations,
  baseVersion: 3,
  baseCreatedAt: createdAt,
  mustExist: true,
} as const;
const plain = { version: 3, owner: false } as const;
const creators = { version: 3, owner: true } as const;

/**
 * Whole saves (`PUT /api/clip` without an `update`) and what the server answers each, in
 * the order its checks run (`carryOutSave`, `checkUpdate`). The route's tests and the fake server
 * the clip page's tests use both run every case, so the fake can't drift from the route. Appends
 * and the beside-save rule have their own cases (`BESIDE_SAVE_CASES`, the SQL tests).
 */
export const SAVE_CASES: readonly SaveCase[] = [
  { when: "text over the clip's version", clip: plain, body: text, outcome: "saved" },
  {
    when: "text over a version the clip moved past",
    clip: { ...plain, version: 4 },
    body: text,
    outcome: "stale",
  },
  {
    when: "text typed on a clip made again under the name",
    clip: plain,
    body: { ...text, baseCreatedAt: otherCreatedAt },
    outcome: "stale",
  },
  {
    when: "text under a key the clip doesn't have",
    clip: plain,
    body: { ...text, expectSalt: salt },
    outcome: "encryption",
  },
  {
    when: "text under the clip's key",
    clip: { ...plain, encrypted: true },
    body: { ...text, expectSalt: salt },
    outcome: "saved",
  },
  {
    // Refused by the body's schema, as the refusal a person can meet (`refusalOfIssue`).
    when: "text a clip can't store",
    clip: plain,
    body: { ...text, content: "a\0b" },
    outcome: "unstorableText",
  },
  {
    when: "text to a clip that doesn't exist",
    clip: null,
    body: text,
    outcome: "notFound",
  },
  {
    when: "a create under a name already taken",
    clip: plain,
    body: { content: "x", createOnly: true },
    outcome: "nameTaken",
  },
  {
    when: "a stranger's text on a burn-after-read clip",
    clip: { ...plain, burnAfterRead: true },
    body: text,
    outcome: "deniedEdit",
  },
  {
    // Who may edit is checked first, so a stranger learns nothing of the version or key.
    when: "a stranger's text on a burn-after-read clip, over an old version and key",
    clip: { ...plain, burnAfterRead: true, version: 4 },
    body: { ...text, expectSalt: salt },
    outcome: "deniedEdit",
  },
  {
    when: "the creator's text on a burn-after-read clip",
    clip: { ...creators, burnAfterRead: true },
    body: text,
    outcome: "saved",
  },
  {
    when: "a setting changed on a clip made again under the name",
    clip: creators,
    body: { ...turnBurnOn, baseCreatedAt: otherCreatedAt },
    outcome: "replaced",
  },
  {
    when: "a setting changed on a clip that exists, naming none",
    clip: creators,
    body: { burnAfterRead: true, mustExist: true, baseBurnVersion: 0 },
    outcome: "invalid",
  },
  {
    when: "text to a clip that exists, naming none",
    clip: plain,
    body: { ...text, baseCreatedAt: undefined },
    outcome: "invalid",
  },
  {
    // A copy sent again while the first lands would apply twice.
    when: "burn-after-read changed on a clip that exists at no setting version",
    clip: creators,
    body: { ...turnBurnOn, baseBurnVersion: undefined },
    outcome: "invalid",
  },
  {
    when: "the creator turning burn-after-read on",
    clip: creators,
    body: turnBurnOn,
    outcome: "saved",
  },
  {
    when: "a stranger turning burn-after-read on",
    clip: plain,
    body: turnBurnOn,
    outcome: "deniedChangeBurn",
  },
  {
    when: "burn-after-read chosen over a setting changed since",
    clip: { ...creators, burnVersion: 1 },
    body: { ...turnBurnOn, baseBurnVersion: 0 },
    outcome: "settingChanged",
  },
  {
    when: "burn-after-read chosen over the setting as it is",
    clip: { ...creators, burnVersion: 1 },
    body: { ...turnBurnOn, baseBurnVersion: 1 },
    outcome: "saved",
  },
  {
    when: "the creator turning encryption on",
    clip: creators,
    body: turnEncryptionOn,
    outcome: "saved",
  },
  {
    when: "a stranger turning encryption on",
    clip: plain,
    body: turnEncryptionOn,
    outcome: "deniedChangeEncryption",
  },
  {
    when: "a stranger turning encryption off",
    clip: { ...plain, encrypted: true },
    body: { ...text, expectSalt: salt, content: "plain", encrypted: false },
    outcome: "deniedChangeEncryption",
  },
  {
    // Encryption only restated is no change: anyone with the link may save so.
    when: "a stranger's text restating that the clip is plain",
    clip: plain,
    body: { ...text, encrypted: false },
    outcome: "saved",
  },
  {
    when: "a stranger's text restating the clip's key",
    clip: { ...plain, encrypted: true },
    body: { ...text, expectSalt: salt, encrypted: true, salt, keyCheck, keyKind, kdfIterations },
    outcome: "saved",
  },
  {
    when: "a stranger's text naming another way the clip's key is made, under its salt",
    clip: { ...plain, encrypted: true },
    body: { ...text, expectSalt: salt, encrypted: true, salt, keyCheck, keyKind: "link" },
    outcome: "deniedChangeEncryption",
  },
  {
    when: "the creator turning encryption on with a file attached",
    clip: { ...creators, files: 1 },
    body: turnEncryptionOn,
    outcome: "filesBlockEncryption",
  },
  {
    // A new key makes the stored text unreadable unless it is replaced with it.
    when: "the creator turning encryption on without the text",
    clip: creators,
    body: { ...turnEncryptionOn, content: undefined },
    outcome: "invalid",
  },
  {
    when: "the creator turning encryption on over a version the clip moved past",
    clip: { ...creators, version: 4 },
    body: turnEncryptionOn,
    outcome: "stale",
  },
];
