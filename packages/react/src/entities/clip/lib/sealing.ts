import { createSealing, sealLimitsOf } from "@copypaste/client/sealing";
import * as CONFIG from "#/shared/config";
import {
  decryptBytes,
  decryptText,
  deriveKey,
  encryptBytes,
  encryptText,
  importLinkKey,
  newSalt,
} from "#/shared/crypto";

/**
 * How the page seals a clip's text, doc and file names under its key. The cipher and caps come
 * through `#/shared` (`sealLimitsOf`), not `SEAL_LIMITS`, so the page's tests can stand in for
 * them.
 */
export const {
  sealBytes,
  openBytes,
  sealKeyCheck,
  opensKeyCheck,
  snapshotWithin,
  sealFileMeta,
  openFileMeta,
  sealFile,
  sealText,
  sealAppend,
  openText,
  newClipRequest,
} = createSealing(
  { encryptText, decryptText, encryptBytes, decryptBytes, deriveKey, newSalt, importLinkKey },
  sealLimitsOf(CONFIG),
);
export {
  clipKeyOf,
  FoldNeeded,
  keyFieldsOf,
  keyLockOf,
  needsFold,
} from "@copypaste/client/sealing";
export type {
  KeyLock,
  FileMeta,
  OpenedText,
  SealedAppend,
  SealedFile,
  SealedText,
  TextToSeal,
} from "@copypaste/client/sealing";
