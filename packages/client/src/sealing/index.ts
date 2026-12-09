// How a clip's text, doc and file names are sealed under its key, and opened again.
export {
  type ChangesToAppend,
  type Cipher,
  createSealing,
  FoldNeeded,
  type FileMeta,
  needsFold,
  type OpenedText,
  type CollectSealed,
  type SealedFile,
  type SealedText,
  type SealedAppend,
  SEAL_LIMITS,
  type SealCaps,
  type SealKey,
  sealLimitsOf,
  type SealLimits,
  type Sealing,
  type TextToSeal,
} from "./sealing.ts";
export {
  type ClipKeyLock,
  clipKeyLockOf,
  type HeldKey,
  type KeyedClipInputs,
  keyedClipRequester,
  lockOfHeld,
  type NewClipInputs,
  type NewKeyedClip,
} from "./new-keyed-clip.ts";
export {
  createEntryKeys,
  EntryKeyUnknown,
  type EntryCipher,
  type EntryKeys,
  type EntryOpener,
} from "./entry-keys.ts";
export {
  createLinkKeys,
  linkedKeyOf,
  type GivenLink,
  type LinkedKey,
  type LinkKeyCipher,
  type LinkKeys,
} from "./link-keys.ts";
export {
  type ClipKey,
  type ClipKeys,
  createClipKeys,
  type FileKey,
  type KeyCipher,
  type MadeSlot,
  type OpenedKey,
  type SlotOpener,
} from "./clip-key.ts";
