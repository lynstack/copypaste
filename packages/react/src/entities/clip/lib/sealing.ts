import {
  createClipKeys,
  createEntryKeys,
  createSealing,
  createLinkKeys,
  keyedClipRequester,
  sealLimitsOf,
} from "@copypaste/client/sealing";
import { siteLimits } from "#/shared/api";
import * as CONFIG from "#/shared/config";
import {
  contentKey,
  contentKeyBits,
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
  entryKeyMac,
  fileCipherKey,
  isEntryKeyOfLink,
  linkAuthToken,
  linkSecretsKey,
  linkSlotKeys,
  newEntryKeyPair,
  newFileKey,
  newKeyId,
  newLinkSecret,
  newRootSecret,
  openEntry,
  openLinkSecret,
  passphraseSlotKeys,
  readSlotKeys,
  sealEntry,
  sealLinkSecret,
  unwrapContentKey,
  unwrapEntryPrivateKey,
  unwrapFileKey,
  unwrapRootSecret,
  wrapContentKey,
  wrapEntryPrivateKey,
  wrapFileKey,
  wrapRootSecret,
  writeProof,
} from "#/shared/crypto";

/**
 * How the page seals a clip's text, doc and file names under its key, within the site's limits as
 * the tab's record holds them. The cipher and caps come through `#/shared` (`sealLimitsOf`), not
 * `SEAL_LIMITS`, so the page's tests can stand in for them. A clip's key is made by `clipKeys`.
 */
export const {
  sealBytes,
  openBytes,
  sealFileMeta,
  openFileMeta,
  sealFile,
  openFileStream,
  sealText,
  sealAppend,
  openText,
} = createSealing({ encryptText, decryptText, encryptBytes, decryptBytes }, () =>
  sealLimitsOf(CONFIG, siteLimits.get()),
);

/** How the page makes and opens a clip's key, its slots and its files' keys. */
export const clipKeys = createClipKeys({
  newRootSecret,
  newKeyId,
  contentKey,
  linkSecretsKey,
  writeProof,
  passphraseSlotKeys,
  linkSlotKeys,
  wrapRootSecret,
  unwrapRootSecret,
  sealLinkSecret,
  openLinkSecret,
  newFileKey,
  wrapFileKey,
  unwrapFileKey,
  fileCipherKey,
  newLinkSecret,
  newEntryKeyPair,
  wrapEntryPrivateKey,
});

/** A new clip's create from text typed in one go, under a new clip key: the home page's. */
export const newClipRequest = keyedClipRequester(clipKeys, sealText);

export {
  clipKeyLockOf,
  EntryKeyUnknown,
  FoldNeeded,
  linkedKeyOf,
  lockOfHeld,
  needsFold,
} from "@copypaste/client/sealing";
export type {
  ClipKey,
  ClipKeyLock,
  FileMeta,
  HeldKey,
  MadeSlot,
  NewKeyedClip,
  OpenedKey,
  OpenedText,
  SealedAppend,
  SealedFile,
  SealedText,
  SealKey,
  SlotOpener,
  TextToSeal,
} from "@copypaste/client/sealing";

/** How the page seals what a write-only link sends, and opens a clip's entries. */
export const entryKeys = createEntryKeys({
  sealEntry,
  openEntry,
  unwrapEntryPrivateKey,
  isEntryKeyOfLink,
});

/** How the page gives a clip's read-only link, and reads a clip by one. */
export const linkKeys = createLinkKeys({
  newLinkSecret,
  linkAuthToken,
  contentKeyBits,
  readSlotKeys,
  wrapContentKey,
  unwrapContentKey,
  sealLinkSecret,
  openLinkSecret,
  entryKeyMac,
});
