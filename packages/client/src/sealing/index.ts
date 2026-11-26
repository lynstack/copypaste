// How a clip's text, doc and file names are sealed under its key, and opened again.
export {
  type ChangesToAppend,
  type Cipher,
  createSealing,
  FoldNeeded,
  type FileMeta,
  needsFold,
  type OpenedText,
  type SealedFile,
  type SealedText,
  type SealedAppend,
  SEAL_LIMITS,
  type SealCaps,
  sealLimitsOf,
  type SealLimits,
  type Sealing,
  type TextToSeal,
} from "./sealing.ts";
export type { NewClipInputs, NewClipRequest } from "./new-clip.ts";
export { clipKeyOf, keyFieldsOf, type KeyLock, keyLockOf } from "./key-lock.ts";
