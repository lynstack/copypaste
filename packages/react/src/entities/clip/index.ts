// The rules every user of a clip shares are @copypaste/core's.
export {
  canDoWithKey,
  ownDeniedCode,
  deniedCode,
  LINK_KINDS,
  SENDING_LINK_KINDS,
  type ClipAction,
  type LinkKind,
  type RefusableAction,
} from "@copypaste/core/access";
export { isLiveFile, keyChangeBlockedByFiles, shownFileLiveness } from "@copypaste/core/files";
export { generateMemorableSlug, isValidSlug, normalizeSlug } from "@copypaste/core/slug";
export { CLIP_LINK_PAGE } from "@copypaste/core/paths";
export {
  CLIP_NAME_IN_LOCATION,
  clipInLocation,
  clipAddressPath,
  holderLinkPath,
  type HeldLink,
  type ClipLocation,
  type NoClipReason,
} from "@copypaste/core/clip-link";
export { extendedExpiry, initialExpiry } from "@copypaste/core/expiry";
export { textFitsSite, textOverLimit } from "./model/site-text";
export { pastedAs, type PastedAs } from "./model/paste";
export { clipKindOf, tabMay, tabRequester } from "./model/tab-access";
export { admitFiles } from "./model/attachments";
export { handOffFiles, takeHandedOffFiles } from "./model/file-handoff";
export { TextSize } from "./ui/text-size";
export {
  EMPTY_PASSPHRASE_DRAFT,
  NewPassphraseAid,
  useNewPassphrase,
  useNewPassphraseDraft,
  type NewPassphrase,
  type NewPassphraseDraft,
} from "./ui/new-passphrase";
export { OpenClipByName, type OpenClipLayout } from "./ui/open-clip-by-name";
export { clipTitle } from "./lib/clip-title";
export { loadSeen, opensNothing, type ClipLoadSeen, type KeptSlotKey } from "./lib/opens-nothing";
export { createUnderFreeName, type NewClipAttempt } from "./api/new-clip";
export {
  clipKeyLockOf,
  clipKeys,
  entryKeys,
  EntryKeyUnknown,
  FoldNeeded,
  linkedKeyOf,
  lockOfHeld,
  needsFold,
  newClipRequest,
  openBytes,
  openFileStream,
  openFileMeta,
  openText,
  sealBytes,
  sealFile,
  sealFileMeta,
  sealAppend,
  sealText,
  linkKeys,
  type ClipKey,
  type ClipKeyLock,
  type FileMeta,
  type HeldKey,
  type MadeSlot,
  type NewKeyedClip,
  type OpenedKey,
  type OpenedText,
  type SealedAppend,
  type SealedFile,
  type SealedText,
  type SealKey,
  type SlotOpener,
  type TextToSeal,
} from "./lib/sealing";
