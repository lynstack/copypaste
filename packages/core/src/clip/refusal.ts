/**
 * Refusals the API's schemas also give, word for word, when a body breaks them. The site's own
 * numbers are in its limits (`GET /api/settings`), which the page words.
 */
export const CONTENT_TOO_LARGE =
  "Text is larger than this site allows. Shorten it, or move it into a file.";
export const FILE_TOO_LARGE = "File is larger than this site allows";
export const EMPTY_FILE = "Empty files can't be attached";
export const UNSTORABLE_TEXT =
  "Text holds a character that can't be saved: a NUL, or half of a surrogate pair";

/**
 * Every refusal a person can meet, by the code the API responds with beside an English `error`
 * meant for developers; the page shows its own words for the code. The status and the `error`
 * live here once, for every route that refuses with that code.
 */
export const REFUSALS = {
  notFound: { status: 404, error: "Clip not found or expired" },
  alreadyRevealed: { status: 404, error: "Clip was already revealed" },
  fileNotFound: { status: 404, error: "File not found" },
  nameTaken: { status: 409, error: "That clip name is already taken" },
  // Transient, so a write is retried under its key: an earlier attempt may still be committing.
  busy: { status: 503, error: "This clip is being changed by someone else. Try again." },
  stale: { status: 409, error: "This clip changed since these words were typed" },
  replaced: { status: 409, error: "This clip was deleted and created again" },
  encryption: { status: 409, error: "Clip encryption changed on another device" },
  settingChanged: { status: 409, error: "This setting was changed on another device" },
  logFull: {
    status: 409,
    error: "This clip holds too many changes beyond its state: save its whole text and state",
  },
  filesBlockEncryption: { status: 409, error: "Remove attached files before changing encryption" },
  lifetimeNotOffered: { status: 409, error: "This site doesn't offer that lifetime" },
  neverExpires: {
    status: 409,
    error: "This clip is kept while in use; its expiry can't be extended",
  },
  fileEncryptionChanged: {
    status: 409,
    error: "This clip's encryption changed. Attach the file again.",
  },
  filesFull: { status: 409, error: "This clip holds as many files as this site allows" },
  filesChanged: { status: 409, error: "This clip's files changed. Try again." },
  slotsChanged: {
    status: 409,
    error: "This clip's passphrase or secret links changed. Try again.",
  },
  keySlotsFull: {
    status: 409,
    error: "This clip holds as many passphrases or secret links of this kind as it may",
  },
  linksFull: {
    status: 409,
    error: "This clip holds as many links of this kind as it may",
  },
  linksChanged: { status: 409, error: "This clip's links changed on another device" },
  // A clip holding as many entries, sent by its write-only links, as one may until a device
  // holding its name merges them.
  entriesFull: { status: 409, error: "This clip holds as much sent into it as it may for now" },
  // Entries a device read, which another merged or dropped first.
  entriesChanged: { status: 409, error: "This clip's entries were taken on another device" },
  // A change of the clip's key while it holds entries, which a device merges or drops first.
  entriesPending: {
    status: 409,
    error: "This clip holds entries sent into it. Merge or drop them first.",
  },
  // A slot id another request gave the clip: a fault of the device, which retrying won't mend,
  // but a slot made anew will.
  slotTaken: { status: 409, error: "This clip already has a slot of that id" },
  // A link id another request gave the clip, as a slot's: the link made anew mends it.
  linkTaken: { status: 409, error: "This clip already has a link of that id" },
  // A 409, not a 5xx: a client retries a 5xx for hours, and room comes back only as files
  // expire.
  storageFull: {
    status: 409,
    error: "This site's files take all the room it has. Try again once some have expired.",
  },
  // The database is as large as it may get: no new clip until its operator gives it room. A
  // 409, as `storageFull`.
  siteFull: {
    status: 409,
    error: "This site has no room for new clips for now. Try again later.",
  },
  // The requester's address saved its day's worth, of files, of text added to clips or of whole
  // texts written: a 409, as `storageFull`,
  // never a 429, which a client retries.
  addressBudgetSpent: {
    status: 409,
    error: "This network has saved as much as this site takes from one in a day. Try tomorrow.",
  },
  // The requester's address, or every address together, was sent its day's worth of clips' text:
  // 409s, as `storageFull`.
  addressReadsSpent: {
    status: 409,
    error: "This network has read as much as this site sends one in a day. Try tomorrow.",
  },
  siteReadsSpent: {
    status: 409,
    error: "This site has sent as much of its clips as it may in a day. Try tomorrow.",
  },
  // A site with no file store (`takesFiles`): a 409, as `storageFull`, which no retry mends.
  filesOff: { status: 409, error: "This site doesn't take files" },
  tooLarge: { status: 413, error: CONTENT_TOO_LARGE },
  fileTooLarge: { status: 413, error: FILE_TOO_LARGE },
  emptyFile: { status: 400, error: EMPTY_FILE },
  unstorableText: { status: 400, error: UNSTORABLE_TEXT },
  uploadMissing: { status: 409, error: "Upload not found in storage" },
  uploadExpired: { status: 410, error: "This upload took too long. Attach the file again." },
  deniedEdit: { status: 403, error: "Burn-after-read clips can only be edited by their creator" },
  deniedExtend: { status: 403, error: "Only the creator can extend a burn-after-read clip" },
  deniedDelete: { status: 403, error: "Only the creator can delete a burn-after-read clip" },
  deniedAttachFiles: {
    status: 403,
    error: "Only the creator can attach files to a burn-after-read clip",
  },
  deniedReadFiles: { status: 403, error: "This clip must be revealed first" },
  // The same for a link never given, turned off, or of a clip that ended: none of them tells
  // anyone trying links which once worked.
  linkGone: { status: 404, error: "This link no longer works" },
  deniedLiveSync: {
    status: 403,
    error: "Live sync is only available to the creator of this clip",
  },
  liveSyncUnavailable: { status: 503, error: "Live sync is not set up on this server" },
  keyRequired: { status: 403, error: "This clip's key is required" },
  deniedChangeBurn: { status: 403, error: "Only the creator can change burn-after-read" },
  deniedChangeEncryption: { status: 403, error: "Only the creator can change encryption" },
  deniedChangeLifetime: {
    status: 403,
    error: "Only the creator can change whether a clip expires",
  },
  // A read-only or write-only link's holder asking what its link doesn't grant.
  deniedByLink: { status: 403, error: "This link doesn't allow that" },
  deniedManageLinks: {
    status: 403,
    error: "Only the creator hands out a clip's links, and never on a burn-after-read clip",
  },
  siteLocked: { status: 401, error: "Site locked" },
  sitePasswordWrong: { status: 401, error: "Wrong site password" },
} as const satisfies Record<string, { status: number; error: string }>;

export type RefusalCode = keyof typeof REFUSALS;

export const REFUSAL_CODES = Object.keys(REFUSALS) as RefusalCode[];

export function isRefusalCode(code: unknown): code is RefusalCode {
  return REFUSAL_CODES.some((known) => known === code);
}

/**
 * The refusals over one of the site's limits (`SiteLimits`): a client that meets one asks for
 * the limits again, as the operator may have changed them.
 */
export const LIMIT_REFUSALS: ReadonlySet<RefusalCode> = new Set<RefusalCode>([
  "tooLarge",
  "fileTooLarge",
  "filesFull",
  "filesOff",
  "lifetimeNotOffered",
  "linksFull",
]);

/**
 * The refusals that say the clip is no longer as the request was checked against (a newer
 * version, key, setting, file, link or entry list, or a clip under the name meanwhile): a client
 * that meets one loads the clip again before it tries again. Every other 409 is in
 * `CONFLICTS_NOT_MOVED_ON`.
 */
export const MOVED_ON: ReadonlySet<RefusalCode> = new Set<RefusalCode>([
  "nameTaken",
  "stale",
  "replaced",
  "encryption",
  "settingChanged",
  "filesBlockEncryption",
  "neverExpires",
  "fileEncryptionChanged",
  "filesFull",
  "filesChanged",
  "slotsChanged",
  "linksChanged",
  "entriesChanged",
  "entriesPending",
]);

/**
 * The 409s a load mends nothing of: a log to fold (`logFull`, a whole save instead), a lifetime
 * the site stopped offering (`LIMIT_REFUSALS`), an upload storage never received, a site whose
 * files take all its room or that takes none, or whose clips do, an address or a site that spent
 * its day's budget, a clip with no room for another key slot or link of that kind, or for
 * another entry, or with a slot of the id sent already.
 */
export const CONFLICTS_NOT_MOVED_ON: ReadonlySet<RefusalCode> = new Set<RefusalCode>([
  "logFull",
  "lifetimeNotOffered",
  "uploadMissing",
  "storageFull",
  "siteFull",
  "addressBudgetSpent",
  "addressReadsSpent",
  "siteReadsSpent",
  "filesOff",
  "keySlotsFull",
  "linksFull",
  "slotTaken",
  "linkTaken",
  "entriesFull",
]);

/**
 * The refusals of a write the site has no room for now: its database is as large as it may get,
 * the requester's address saved its day's worth (of whole texts too, so a deletion of text may
 * be refused), or its address or the site read its day's worth, as a save is sent what others
 * saved since. What was sent stays unsaved, and the same write may pass later, so a client keeps
 * it without sending it again on its own.
 */
export const OUT_OF_ROOM: ReadonlySet<RefusalCode> = new Set<RefusalCode>([
  "siteFull",
  "addressBudgetSpent",
  "addressReadsSpent",
  "siteReadsSpent",
]);
