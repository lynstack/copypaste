import type { ApiError } from "@copypaste/client/api";
import type { RefusalCode } from "@copypaste/core/refusals";

/** Who may do what only the creator may, as a person at the terminal knows them. */
const ONLY_CREATOR = "Only the device that made this burn-after-read clip can";

/**
 * What the CLI says of each refusal, by its code: the API's own `error` is for developers, and
 * a terminal's reader acts on these. A code added to `REFUSALS` fails to compile until worded.
 */
export const REFUSAL_WORDS: Record<RefusalCode, string> = {
  notFound: "No clip by that name: it expired, was deleted, or never existed.",
  alreadyRevealed: "This clip was already opened, which deleted it.",
  fileNotFound: "That file isn't in this clip any more.",
  nameTaken: "That clip name is taken.",
  busy: "Someone else is changing this clip. Try again.",
  stale: "The clip changed meanwhile. Try again.",
  replaced: "The clip was deleted and made again meanwhile, so nothing was changed.",
  encryption: "The clip's encryption changed on another device. Try again.",
  settingChanged: "This setting was changed on another device, so yours wasn't applied.",
  logFull: "The clip has many changes waiting to be combined. Try again.",
  filesBlockEncryption: "Remove the clip's files before changing its encryption.",
  lifetimeNotOffered: "This site doesn't offer that lifetime.",
  neverExpires: "This clip is kept while in use, so it needs no more time.",
  fileEncryptionChanged: "The clip's encryption changed. Attach the file again.",
  filesFull: "This clip holds as many files as this site allows.",
  filesChanged: "The clip's files changed meanwhile. Try again.",
  keySlotsFull: "This clip can't hold another passphrase or secret link of this kind.",
  slotTaken: "Couldn't add it. Try again.",
  linkTaken: "Couldn't give the link. Try again.",
  linksFull: "This clip holds as many links of this kind as it may. Turn one off first.",
  linksChanged: "This clip's links changed on another device. Try again.",
  entriesFull: "This clip can't take more for now. Try again once it has been opened.",
  entriesChanged: "What was sent into this clip was taken in on another device. Try again.",
  entriesPending: "Text sent into this clip is waiting. Open the clip to take it in first.",
  slotsChanged: "This clip's passphrase or secret link changed on another device. Try again.",
  storageFull: "This site has no room for more files. Try again once older ones expire.",
  siteFull: "This site has no room for new clips for now. Try again later.",
  addressBudgetSpent:
    "Your network has saved as much as this site takes from one in a day. Try again tomorrow.",
  addressReadsSpent:
    "Your network has read as much as this site sends one in a day. Try again tomorrow.",
  siteReadsSpent: "This site has sent as much as it may today. Try again tomorrow.",
  filesOff: "This site doesn't take files.",
  tooLarge: "The text is longer than this site allows.",
  fileTooLarge: "The file is larger than this site allows.",
  emptyFile: "Empty files can't be attached.",
  unstorableText:
    "The text holds a character no clip can store: a NUL, or half of a surrogate pair.",
  uploadMissing: "The upload didn't reach storage. Attach the file again.",
  uploadExpired: "The upload took too long. Attach the file again.",
  deniedEdit: `${ONLY_CREATOR} change it.`,
  deniedExtend: `${ONLY_CREATOR} extend it.`,
  deniedDelete: `${ONLY_CREATOR} delete it.`,
  deniedAttachFiles: `${ONLY_CREATOR} attach files to it.`,
  deniedReadFiles: "This clip burns after reading: show it first, with copypaste get --reveal.",
  deniedLiveSync: "Live sync is only for the device that made this clip.",
  liveSyncUnavailable: "This site has no live sync.",
  keyRequired: "This needs the clip's key: its passphrase, or its full link.",
  deniedChangeBurn: `${ONLY_CREATOR} change whether it burns.`,
  deniedChangeEncryption: `${ONLY_CREATOR} change its encryption.`,
  deniedChangeLifetime: `${ONLY_CREATOR} change whether it expires.`,
  linkGone: "This link no longer works: it was turned off, or its clip ended.",
  deniedByLink: "This link doesn't allow that: it only reads the clip, or only sends to it.",
  deniedManageLinks:
    "Only the device that made this clip can hand out its links, never on a clip that burns after reading.",
  siteLocked: "This site is locked by a password.",
  sitePasswordWrong: "Wrong site password.",
};

/** What the CLI says of a response, or a clip, it can't read: one of a newer version's. */
export const UNREADABLE =
  "The site's answer couldn't be read: it may run a newer version. Update the CLI.";

/** Whether `err` is the site failing on its side (a 5xx), which did respond. */
const serverError = (err: ApiError) => err.failure === "refused" && err.status >= 500;

/**
 * What the CLI says of an API failure that names no refusal it knows, by how it failed: no
 * response, none in time, a server error, too many requests, another status, a response it can't
 * read, or file storage refusing an upload.
 */
export function apiFailureWords(err: ApiError): string {
  switch (err.failure) {
    case "offline":
      return "Couldn't reach the site. Check the connection, then try again.";
    case "timedOut":
      return "The site took too long to answer. Try again later.";
    case "unreadable":
      return UNREADABLE;
    case "storage":
      return `File storage refused the file (error ${err.status}). Try again.`;
    case "refused":
      if (serverError(err)) return `The site had a problem (error ${err.status}). Try again later.`;
      if (err.status === 429) return "The site is getting too many requests. Try again later.";
      return `The site refused this (error ${err.status}).`;
  }
}

/** What the CLI says while a write that got no response waits to be retried. */
export const NO_ANSWER_TRYING_AGAIN = "The site didn't answer. Trying again…\n";

/** What the CLI says each time a write waits to be retried after `cause`. */
export function tryingAgain(cause: ApiError): string {
  if (cause.code === "busy") return "Someone else is changing this clip. Trying again…\n";
  if (serverError(cause)) return `The site had a problem (error ${cause.status}). Trying again…\n`;
  if (cause.status === 429) return "The site is getting too many requests. Trying again…\n";
  return NO_ANSWER_TRYING_AGAIN;
}
