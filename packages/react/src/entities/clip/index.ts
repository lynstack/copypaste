// The rules every user of a clip shares are @copypaste/core's.
export { canDo, DENIED_CODE, type ClipAction, type RefusableAction } from "@copypaste/core/access";
export { isLiveFile, keyChangeBlockedByFiles, shownFileLiveness } from "@copypaste/core/files";
export { generateMemorableSlug, isValidSlug, normalizeSlug } from "@copypaste/core/slug";
export { CLIP_LINK_PAGE } from "@copypaste/core/paths";
export {
  CLIP_NAME_IN_LOCATION,
  clipInLocation,
  clipLinkPath,
  type ClipLocation,
  type NoClipReason,
} from "@copypaste/core/clip-link";
export { extendedExpiry, initialExpiry } from "@copypaste/core/expiry";
export { textFitsSite, textOverLimit } from "./model/site-text";
export { pastedAs, type PastedAs } from "./model/paste";
export { admitFiles } from "./model/attachments";
export { handOffFiles, takeHandedOffFiles } from "./model/file-handoff";
export { BurnToggle } from "./ui/burn-toggle";
export { TextSize } from "./ui/text-size";
export { clipTitle } from "./lib/clip-title";
export { opensNothing, type ClipLoadSeen } from "./lib/opens-nothing";
export { createUnderFreeName, type NewClipAttempt } from "./api/new-clip";
export {
  FoldNeeded,
  needsFold,
  newClipRequest,
  openBytes,
  openFileMeta,
  openText,
  opensKeyCheck,
  sealBytes,
  sealFile,
  sealFileMeta,
  sealKeyCheck,
  sealAppend,
  sealText,
  snapshotWithin,
  clipKeyOf,
  keyFieldsOf,
  keyLockOf,
  type FileMeta,
  type KeyLock,
  type OpenedText,
  type SealedAppend,
  type SealedFile,
  type SealedText,
  type TextToSeal,
} from "./lib/sealing";
