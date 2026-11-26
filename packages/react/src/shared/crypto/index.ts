// The encryption format is @copypaste/crypto's; the keys this browser keeps are the app's.
export {
  decryptBytes,
  decryptText,
  deriveKey,
  encryptBytes,
  encryptText,
  newSalt,
} from "@copypaste/crypto/cipher";
export { importLinkKey, newLinkSecret } from "@copypaste/crypto/link-key";
export {
  type KeySource,
  linkSecretOf,
  lockOf,
  passphraseSource,
  type SourcedKey,
} from "./key-source";
export { newTabKeys, type TabKey, type TabKeys, tabKeys } from "./tab-keys";
export {
  forgetStoredKey,
  forgetStoredKeyIf,
  KEY_STORE,
  loadStoredKey,
  storeKey,
  type StoredKey,
  watchStoredKey,
} from "./key-store";
