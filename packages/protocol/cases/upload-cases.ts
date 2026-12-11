import type { RefusalCode } from "@copypaste/core/refusals";
import type { AppendCaseBody } from "./append-cases.ts";
import { SLOTS_REQUESTERS, type SlotsRequester } from "./save-cases.ts";

/** The clip an upload case finds, whether its requester created it, and its files uploaded. */
export type UploadCaseClip = {
  owner: boolean;
  burnAfterRead?: boolean;
  /** Encrypted under `SAVE_CASE.keyId`, its files' keys wrapped under its own. */
  encrypted?: boolean;
  /** The requester sends the write proof of the clip's key (`SAVE_CASE.keyProof`). */
  provesKey?: boolean;
  files: number;
  /** The site's files, this clip's and others', already take `UPLOAD_LIMITS.storageBytes`. */
  storageFull?: boolean;
};

export type UploadCase = {
  when: string;
  clip: UploadCaseClip | null;
  /** The key the file is sealed under: the clip's own (none if unencrypted), another's, or none. */
  key: AppendCaseBody["key"];
  /**
   * The file's own key is sent wrapped under the clip's (`SAVE_CASE.wrappedKey`), as a device sends
   * it with a key; the cases without one, or with one and no key, reach only the database, as the
   * API refuses them (`NewFileRequest`).
   */
  wrappedKey?: boolean;
  /** The site has no file store (`takesFiles`): it refuses before it reads the clip. */
  noFileStore?: boolean;
  /** The requester's address is past its day of uploads (`spend_address_budget`). */
  addressSpent?: boolean;
  /** The clip the upload names, by its `createdAt`: the one under the name unless "replaced". */
  names?: "replaced";
  /**
   * Which check decides it: the route's (`changeFreshClip`), or
   * `register_clip_file_as_authorized`'s.
   */
  checkedBy: "route" | "database";
  outcome: "registered" | RefusalCode;
};

/**
 * The limits in these cases, not the server's: files a clip holds, and bytes the site's files
 * hold together (room for every case's but those that fill it).
 */
export const UPLOAD_LIMITS = { files: 2, storageBytes: 1000 } as const;

const plain = { owner: false, files: 0 } as const;
const encrypted = { ...plain, encrypted: true, provesKey: true } as const;

/** Who may attach a file to an encrypted clip: whoever proves its key (`canDo`). */
const BY_SLOTS_REQUESTER: Record<SlotsRequester, UploadCase["outcome"]> = {
  "a stranger": "keyRequired",
  "a stranger with the key": "registered",
  "the creator": "keyRequired",
  "the creator with the key": "registered",
};

/**
 * Registering an upload (`POST /api/clip/files`) and what the server returns for each, in the
 * order its checks run. The route's tests run the cases its own checks decide, the SQL tests
 * those `register_clip_file_as_authorized` decides, and the fake server the clip page's tests use
 * runs every case.
 */
export const UPLOAD_CASES: readonly UploadCase[] = [
  {
    when: "anyone attaching a file",
    clip: plain,
    key: "clip's",
    checkedBy: "route",
    outcome: "registered",
  },
  {
    when: "anyone attaching a file on a site with no file store",
    clip: plain,
    noFileStore: true,
    key: "clip's",
    checkedBy: "route",
    outcome: "filesOff",
  },
  {
    // Before the clip is read: whether there is one, and who asks, changes nothing.
    when: "a file attached to no clip on a site with no file store",
    clip: null,
    noFileStore: true,
    key: "clip's",
    checkedBy: "route",
    outcome: "filesOff",
  },
  {
    when: "a stranger attaching a file to a burn-after-read clip on a site with no file store",
    clip: { ...plain, burnAfterRead: true },
    noFileStore: true,
    key: "clip's",
    checkedBy: "route",
    outcome: "filesOff",
  },
  {
    when: "a file attached to no clip",
    clip: null,
    key: "clip's",
    checkedBy: "route",
    outcome: "notFound",
  },
  {
    when: "a file attached to a clip made again under the name",
    clip: plain,
    key: "clip's",
    names: "replaced",
    checkedBy: "route",
    outcome: "replaced",
  },
  {
    when: "a stranger attaching a file to a burn-after-read clip",
    clip: { ...plain, burnAfterRead: true },
    key: "clip's",
    checkedBy: "route",
    outcome: "deniedAttachFiles",
  },
  {
    when: "the creator attaching a file to a burn-after-read clip",
    clip: { ...plain, owner: true, burnAfterRead: true },
    key: "clip's",
    checkedBy: "route",
    outcome: "registered",
  },
  ...Object.entries(SLOTS_REQUESTERS).map(([who, requester]): UploadCase => ({
    when: `${who} attaching a file to an encrypted clip, its key wrapped under the clip's`,
    clip: { ...encrypted, provesKey: false, ...requester },
    key: "clip's",
    wrappedKey: true,
    checkedBy: "route",
    outcome: BY_SLOTS_REQUESTER[who as SlotsRequester],
  })),
  {
    when: "a file with room for it",
    clip: { ...plain, files: UPLOAD_LIMITS.files - 1 },
    key: "clip's",
    checkedBy: "database",
    outcome: "registered",
  },
  {
    when: "a file past the limit",
    clip: { ...plain, files: UPLOAD_LIMITS.files },
    key: "clip's",
    checkedBy: "database",
    outcome: "filesFull",
  },
  {
    when: "a file the site has no room for",
    clip: { ...plain, storageFull: true },
    key: "clip's",
    checkedBy: "database",
    outcome: "storageFull",
  },
  {
    // The clip's own limit is checked first: removing one of its files makes room.
    when: "a file past the limit, the site full too",
    clip: { ...plain, files: UPLOAD_LIMITS.files, storageFull: true },
    key: "clip's",
    checkedBy: "database",
    outcome: "filesFull",
  },
  {
    when: "a file by an address past its day of uploads",
    clip: plain,
    key: "clip's",
    addressSpent: true,
    checkedBy: "database",
    outcome: "addressBudgetSpent",
  },
  {
    // The site's room is checked first: nothing is spent on a file it can't take.
    when: "a file by such an address, the site full too",
    clip: { ...plain, storageFull: true },
    key: "clip's",
    addressSpent: true,
    checkedBy: "database",
    outcome: "storageFull",
  },
  {
    when: "a file sealed under a key a plain clip doesn't have",
    clip: plain,
    key: "other",
    wrappedKey: true,
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
  {
    when: "a plain file to an encrypted clip",
    clip: encrypted,
    key: "none",
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
  {
    when: "a file of an encrypted clip, its key wrapped under the clip's",
    clip: encrypted,
    key: "clip's",
    wrappedKey: true,
    checkedBy: "database",
    outcome: "registered",
  },
  {
    // No device could open it: the clip's key opens files only through their wrapped keys.
    when: "a file of an encrypted clip without its key wrapped",
    clip: encrypted,
    key: "clip's",
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
  {
    when: "a file with a wrapped key to a plain clip",
    clip: plain,
    key: "clip's",
    wrappedKey: true,
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
  {
    // The key is checked first: a device that missed a key change learns of it, not the count.
    when: "a file under another key, past the limit",
    clip: { ...plain, files: UPLOAD_LIMITS.files },
    key: "other",
    wrappedKey: true,
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
];
