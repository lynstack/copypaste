import type { RefusalCode } from "@copypaste/core/refusals";
import type { AppendCaseBody } from "./append-cases.ts";

/** The clip an upload case finds, whether its requester created it, and its files uploaded. */
export type UploadCaseClip = {
  owner: boolean;
  burnAfterRead?: boolean;
  encrypted?: boolean;
  files: number;
  /** The site's files, this clip's and others', already take `UPLOAD_LIMITS.storageBytes`. */
  siteFull?: boolean;
};

export type UploadCase = {
  when: string;
  clip: UploadCaseClip | null;
  /** The key the file is sealed under: the clip's own (none if plain), another's, or none. */
  key: AppendCaseBody["key"];
  /** The clip the upload names, by its `createdAt`: the one under the name unless "replaced". */
  names?: "replaced";
  /**
   * Which check answers it: the route's (`changeFreshClip`), or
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

/**
 * Registering an upload (`POST /api/clip/files`) and what the server answers each, in the
 * order its checks run. The route's tests run the cases its own checks answer, the SQL tests
 * those `register_clip_file_as_authorized` answers, and the fake server the clip page's tests use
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
    clip: { ...plain, siteFull: true },
    key: "clip's",
    checkedBy: "database",
    outcome: "storageFull",
  },
  {
    // The clip's own limit is checked first: removing one of its files makes room.
    when: "a file past the limit, the site full too",
    clip: { ...plain, files: UPLOAD_LIMITS.files, siteFull: true },
    key: "clip's",
    checkedBy: "database",
    outcome: "filesFull",
  },
  {
    when: "a file sealed under a key a plain clip doesn't have",
    clip: plain,
    key: "other",
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
  {
    when: "a plain file to an encrypted clip",
    clip: { ...plain, encrypted: true },
    key: "none",
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
  {
    when: "a file sealed under the clip's key",
    clip: { ...plain, encrypted: true },
    key: "clip's",
    checkedBy: "database",
    outcome: "registered",
  },
  {
    // The key is checked first: a device that missed a key change learns of it, not the count.
    when: "a file under another key, past the limit",
    clip: { ...plain, files: UPLOAD_LIMITS.files },
    key: "other",
    checkedBy: "database",
    outcome: "fileEncryptionChanged",
  },
];
