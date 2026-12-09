// The encryption format is @copypaste/crypto's; the keys this browser keeps are the app's.
export { decryptBytes, decryptText, encryptBytes, encryptText } from "@copypaste/crypto/cipher";
export {
  contentItemData,
  contentKey,
  contentKeyBits,
  fileCipherKey,
  linkAuthToken,
  linkSecretsKey,
  linkSlotKeys,
  newFileKey,
  newKeyId,
  newRootSecret,
  openLinkSecret,
  passphraseSlotKeys,
  readSlotKeys,
  sealLinkSecret,
  unwrapContentKey,
  unwrapFileKey,
  unwrapRootSecret,
  wrapContentKey,
  wrapFileKey,
  wrapRootSecret,
  writeProof,
} from "@copypaste/crypto/clip-keys";
export {
  entryKeyMac,
  isEntryKeyOfLink,
  newEntryKeyPair,
  openEntry,
  sealEntry,
  unwrapEntryPrivateKey,
  wrapEntryPrivateKey,
} from "@copypaste/crypto/entry-keys";
export { generatePassphrase } from "@copypaste/crypto/generated-passphrase";
export { newLinkSecret } from "@copypaste/crypto/link-key";
export { type HeldKey, linkSecretOf } from "./key-source";
export { newTabKeys, type ProvenKey, type TabKey, type TabKeys, tabKeys } from "./tab-keys";
export {
  forgetStoredKey,
  forgetStoredKeyIf,
  KEY_STORE,
  loadStoredKey,
  storeKey,
  type StoredKey,
  watchStoredKey,
} from "./key-store";
