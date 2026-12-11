import {
  PASSPHRASE_SLOT,
  SAVE_CASE,
  text,
  turnBurnOn,
  turnEncryptionOn,
  type SaveCase,
} from "./save-case-parts.ts";
import { SAVE_SLOTS_CASES } from "./save-slots-cases.ts";

export {
  LINK_SLOT,
  PASSPHRASE_SLOT,
  SAVE_CASE,
  SLOTS_REQUESTERS,
  type SaveCase,
  type SaveCaseClip,
  type SaveCaseOutcome,
  type SlotsRequester,
} from "./save-case-parts.ts";

const { otherCreatedAt, keyId } = SAVE_CASE;
const plain = { version: 3, owner: false } as const;
const creators = { version: 3, owner: true } as const;
/** The create of an encrypted clip, as a device sends it. */
const createInSlots = {
  content: "enc",
  encrypted: true,
  keyId,
  keySlots: [PASSPHRASE_SLOT],
  keyProof: SAVE_CASE.keyProof,
  entryKey: SAVE_CASE.entryKey,
  createOnly: true,
} satisfies SaveCase["body"];

/**
 * Saves (`PUT /api/clip`) and what the server returns for each, in the order its checks run
 * (`carryOutSave`, `checkUpdate`): whole saves, and of an encrypted clip (`SAVE_SLOTS_CASES`) its
 * creates, whole saves and appends, for each requester. The route's tests and the fake server the
 * clip page's tests use both run every case, so the fake can't drift from the route. Appends'
 * versions, keys and logs, and the beside-save rule, have their own cases (`APPEND_CASES`,
 * `BESIDE_SAVE_CASES`, the SQL tests).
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
    body: { ...text, expectKeyId: keyId },
    outcome: "encryption",
  },
  {
    when: "text under the clip's key",
    clip: { ...plain, encrypted: true, provesKey: true },
    body: { ...text, expectKeyId: keyId },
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
    body: { ...text, expectKeyId: keyId },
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
    // A retry sent while the first copy commits would apply twice.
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
    // A key changes only with its slots and its files' keys, which a save doesn't carry.
    when: "the creator turning encryption on by a save",
    clip: creators,
    body: turnEncryptionOn,
    outcome: "invalid",
  },
  {
    when: "the creator turning encryption off by a save",
    clip: { ...creators, encrypted: true, provesKey: true },
    body: { ...text, expectKeyId: keyId, content: "plain", encrypted: false },
    outcome: "invalid",
  },
  {
    when: "a stranger's text restating that the clip is plain",
    clip: plain,
    body: { ...text, encrypted: false },
    outcome: "invalid",
  },
  {
    // A change of the setting alone, which a stranger may not make, whatever the clip's version.
    when: "a stranger turning burn-after-read off a burn-after-read clip",
    clip: { ...plain, burnAfterRead: true, burnVersion: 1 },
    body: { ...turnBurnOn, burnAfterRead: false },
    outcome: "deniedChangeBurn",
  },
  {
    when: "a create in a database as large as it may get",
    clip: null,
    body: { content: "x", createOnly: true },
    site: { databaseFull: true },
    outcome: "siteFull",
  },
  {
    // The name is looked up first: its clip is there to save into.
    when: "a create under a name already taken in such a database",
    clip: plain,
    body: { content: "x", createOnly: true },
    site: { databaseFull: true },
    outcome: "nameTaken",
  },
  {
    when: "text to a clip that exists in such a database",
    clip: plain,
    body: text,
    site: { databaseFull: true },
    outcome: "saved",
  },
  {
    // A save that names no clip makes one where the name is free, as a create does.
    when: "text under a free name in such a database",
    clip: null,
    body: { content: "x" },
    site: { databaseFull: true },
    outcome: "siteFull",
  },
  {
    when: "a create by an address past its day",
    clip: null,
    body: { content: "x", createOnly: true },
    site: { addressSpent: true },
    outcome: "addressBudgetSpent",
  },
  {
    when: "a create by such an address in a database as large as it may get",
    clip: null,
    body: { content: "x", createOnly: true },
    site: { databaseFull: true, addressSpent: true },
    outcome: "siteFull",
  },
  {
    when: "text longer than the clip's by an address past its day",
    clip: plain,
    body: { ...text, content: "longer ".repeat(100) },
    site: { addressSpent: true },
    outcome: "addressBudgetSpent",
  },
  {
    when: "text no longer than the clip's by such an address",
    clip: plain,
    body: { ...text, content: "" },
    site: { addressSpent: true },
    outcome: "saved",
  },
  {
    when: "an update appended by such an address",
    clip: plain,
    body: {
      update: "dXBk",
      baseVersion: 3,
      baseCreatedAt: SAVE_CASE.createdAt,
      mustExist: true,
      expectKeyId: null,
    },
    site: { addressSpent: true },
    outcome: "addressBudgetSpent",
  },
  {
    // A setting stores no text: it spends nothing.
    when: "burn-after-read turned on by its creator at such an address",
    clip: creators,
    body: turnBurnOn,
    site: { addressSpent: true },
    outcome: "saved",
  },
  {
    when: "text no longer than the clip's by an address past its day of whole saves",
    clip: plain,
    body: { ...text, content: "x" },
    site: { addressRewroteItsDay: true },
    outcome: "addressBudgetSpent",
  },
  {
    when: "burn-after-read turned on by its creator at an address past its day of whole saves",
    clip: creators,
    body: turnBurnOn,
    site: { addressRewroteItsDay: true },
    outcome: "saved",
  },
  ...SAVE_SLOTS_CASES,
  {
    when: "the create of an encrypted clip under a name already taken",
    clip: plain,
    body: createInSlots,
    outcome: "nameTaken",
  },
];
