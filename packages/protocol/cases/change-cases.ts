import type { RefusalCode } from "@copypaste/core/refusals";
import { SAVE_CASE } from "./save-cases.ts";

/** The clip a change case finds under the name, and whether its requester created it. */
export type ChangeCaseClip = {
  owner: boolean;
  burnAfterRead?: boolean;
  /** Kept while in use: no `expiresAt`. */
  keptWhileUsed?: boolean;
  expiryVersion?: number;
  /** Files attached: the first has `CHANGE_CASE.fileId`. */
  files?: number;
  /** Encrypted under the key of this salt; plain without one. */
  salt?: string;
};

/** A change of a clip that exists, as the page's API client sends it. */
type ClipChange =
  | { kind: "extend"; minutes: number; baseExpiryVersion: number }
  /** `ttlMinutes`: the lifetime from now, null to keep the clip while in use. */
  | { kind: "setLifetime"; ttlMinutes: number | null; baseExpiryVersion: number }
  | { kind: "delete" }
  /** `expectSalt`: the key the reader checked its passphrase against, null for a plain clip. */
  | { kind: "reveal"; expectSalt: string | null }
  | { kind: "removeFile"; fileId: string };

/**
 * What the server answers: the change made, a reveal that burned the clip, or a refusal by its
 * code.
 */
export type ChangeCaseOutcome = "done" | "burned" | RefusalCode;

export type ChangeCase = {
  when: string;
  clip: ChangeCaseClip | null;
  change: ClipChange;
  /** The clip the change names, by its `createdAt`: the one under the name unless "replaced". */
  names?: "replaced";
  outcome: ChangeCaseOutcome;
};

/** The values a case names: the clip's own (`SAVE_CASE`), and its files'. */
export const CHANGE_CASE = {
  ...SAVE_CASE,
  fileId: "22222222-2222-4222-8222-222222222222",
  otherFileId: "44444444-4444-4444-8444-444444444444",
} as const;

const plain = { owner: false } as const;
const creators = { owner: true } as const;
const burning = { owner: false, burnAfterRead: true } as const;
const extend = { kind: "extend", minutes: 60, baseExpiryVersion: 0 } as const;
const keep = { kind: "setLifetime", ttlMinutes: null, baseExpiryVersion: 0 } as const;
/** A lifetime `TEST_SITE_LIMITS` offers. */
const halfHour = { ...keep, ttlMinutes: 30 } as const;
const remove = { kind: "removeFile", fileId: CHANGE_CASE.fileId } as const;
const reveal = { kind: "reveal", expectSalt: null } as const;

/**
 * Changes of a clip that exists other than saves (`SAVE_CASES`): its expiry, deleting it,
 * revealing it and removing its files, and what the server answers each, in the order its checks
 * run (`changeFreshClip`, then each route's own). The routes' tests and the fake server the clip
 * page's tests use both run every case, so the fake can't drift from the routes; the SQL tests
 * run the reveals `burn_clip` decides.
 */
export const CHANGE_CASES: readonly ChangeCase[] = [
  { when: "anyone adding time", clip: plain, change: extend, outcome: "done" },
  { when: "time added to no clip", clip: null, change: extend, outcome: "notFound" },
  {
    when: "time added to a clip made again under the name",
    clip: plain,
    change: extend,
    names: "replaced",
    outcome: "replaced",
  },
  {
    when: "a stranger adding time to a burn-after-read clip",
    clip: burning,
    change: extend,
    outcome: "deniedExtend",
  },
  {
    when: "time added over an expiry changed since",
    clip: { ...plain, expiryVersion: 1 },
    change: { ...extend, baseExpiryVersion: 0 },
    outcome: "settingChanged",
  },
  {
    when: "time added over the expiry as it is",
    clip: { ...plain, expiryVersion: 1 },
    change: { ...extend, baseExpiryVersion: 1 },
    outcome: "done",
  },
  {
    when: "time added to a clip kept while in use",
    clip: { ...creators, keptWhileUsed: true },
    change: extend,
    outcome: "neverExpires",
  },
  {
    when: "the creator keeping the clip while in use",
    clip: creators,
    change: keep,
    outcome: "done",
  },
  {
    when: "the creator giving a clip kept while in use a lifetime",
    clip: { ...creators, keptWhileUsed: true },
    change: halfHour,
    outcome: "done",
  },
  {
    when: "the creator giving the clip a new lifetime",
    clip: creators,
    change: halfHour,
    outcome: "done",
  },
  {
    when: "the creator giving the clip a lifetime the site doesn't offer",
    clip: creators,
    change: { ...keep, ttlMinutes: 45 },
    outcome: "lifetimeNotOffered",
  },
  {
    // Who may change it is checked first, so a stranger learns nothing of what the site offers.
    when: "a stranger giving the clip a lifetime the site doesn't offer",
    clip: plain,
    change: { ...keep, ttlMinutes: 45 },
    outcome: "deniedChangeLifetime",
  },
  {
    // The version before the lifetime, so a device behind is shown the clip as it is now.
    when: "the creator giving a lifetime the site doesn't offer, over an expiry changed since",
    clip: { ...creators, expiryVersion: 1 },
    change: { ...keep, ttlMinutes: 45 },
    outcome: "settingChanged",
  },
  {
    when: "a stranger keeping the clip while in use",
    clip: plain,
    change: keep,
    outcome: "deniedChangeLifetime",
  },
  {
    when: "a stranger giving the clip a lifetime",
    clip: plain,
    change: halfHour,
    outcome: "deniedChangeLifetime",
  },
  {
    // Who may change it is checked first, so a stranger learns nothing of the version.
    when: "a stranger keeping the clip while in use, over an expiry changed since",
    clip: { ...plain, expiryVersion: 1 },
    change: keep,
    outcome: "deniedChangeLifetime",
  },
  {
    when: "the creator keeping the clip while in use, over an expiry changed since",
    clip: { ...creators, expiryVersion: 1 },
    change: keep,
    outcome: "settingChanged",
  },
  { when: "anyone deleting a clip", clip: plain, change: { kind: "delete" }, outcome: "done" },
  { when: "deleting no clip", clip: null, change: { kind: "delete" }, outcome: "notFound" },
  {
    when: "deleting a clip made again under the name",
    clip: plain,
    change: { kind: "delete" },
    names: "replaced",
    outcome: "replaced",
  },
  {
    when: "a stranger deleting a burn-after-read clip",
    clip: burning,
    change: { kind: "delete" },
    outcome: "deniedDelete",
  },
  {
    when: "the creator deleting a burn-after-read clip",
    clip: { ...creators, burnAfterRead: true },
    change: { kind: "delete" },
    outcome: "done",
  },
  {
    when: "a stranger revealing a burn-after-read clip",
    clip: burning,
    change: reveal,
    outcome: "burned",
  },
  {
    when: "the creator revealing a burn-after-read clip",
    clip: { ...creators, burnAfterRead: true },
    change: reveal,
    outcome: "done",
  },
  {
    when: "revealing a clip anyone reads",
    clip: plain,
    change: reveal,
    outcome: "done",
  },
  { when: "revealing no clip", clip: null, change: reveal, outcome: "notFound" },
  {
    when: "a stranger revealing an encrypted clip under the key it was shown",
    clip: { ...burning, salt: CHANGE_CASE.salt },
    change: { kind: "reveal", expectSalt: CHANGE_CASE.salt },
    outcome: "burned",
  },
  {
    when: "a stranger revealing a clip under a key changed since it was shown",
    clip: { ...burning, salt: CHANGE_CASE.newSalt },
    change: { kind: "reveal", expectSalt: CHANGE_CASE.salt },
    outcome: "encryption",
  },
  {
    when: "a stranger revealing a clip encrypted since it was shown",
    clip: { ...burning, salt: CHANGE_CASE.salt },
    change: reveal,
    outcome: "encryption",
  },
  {
    when: "a stranger revealing a clip no longer encrypted since it was shown",
    clip: burning,
    change: { kind: "reveal", expectSalt: CHANGE_CASE.salt },
    outcome: "encryption",
  },
  {
    when: "the creator revealing a clip under a key changed since, which burns nothing",
    clip: { ...creators, burnAfterRead: true, salt: CHANGE_CASE.newSalt },
    change: { kind: "reveal", expectSalt: CHANGE_CASE.salt },
    outcome: "done",
  },
  {
    when: "revealing a clip made again under the name",
    clip: burning,
    change: reveal,
    names: "replaced",
    outcome: "replaced",
  },
  { when: "anyone removing a file", clip: { ...plain, files: 1 }, change: remove, outcome: "done" },
  {
    when: "removing a file the clip doesn't have",
    clip: { ...plain, files: 1 },
    change: { ...remove, fileId: CHANGE_CASE.otherFileId },
    outcome: "fileNotFound",
  },
  { when: "removing a file of no clip", clip: null, change: remove, outcome: "notFound" },
  {
    when: "removing a file of a clip made again under the name",
    clip: { ...plain, files: 1 },
    change: remove,
    names: "replaced",
    outcome: "replaced",
  },
  {
    when: "a stranger removing a file of a burn-after-read clip",
    clip: { ...burning, files: 1 },
    change: remove,
    outcome: "deniedAttachFiles",
  },
];
