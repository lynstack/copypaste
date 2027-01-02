export { serialQueue } from "./async/serial-queue";
export { sendingCap } from "./async/sending-cap";
export { singleFlight } from "./async/single-flight";
export { taskQueue } from "./async/task-queue";
export { throttle } from "./async/throttle";
export { fromBase64, fromBase64url, toBase64, toBase64url } from "@copypaste/crypto/base64";
export { randomUuid } from "@copypaste/client/http";
export { guardLeaving } from "./browser/leave-guard";
export { useMatchesMedia } from "./browser/media-query";
export { answerNewClip, requestNewClip } from "./browser/new-clip-request";
export { prefersStill, scrollToShow } from "./browser/scroll-to-show";
export { registerServiceWorker } from "./browser/service-worker";
export { useTypedBeforeHydration } from "./browser/typed-before-hydration";
export { DEVICE_NAME_SEPARATOR, deviceName } from "./format/device-name";
export { FILE_KINDS, fileKind, type FileKind, type FileKindName } from "./format/file-kind";
export { nameScreenshot } from "./format/screenshot-name";
export { textFile } from "./format/text-file";
export { detectTextFormat } from "./format/text-format";
export { errorMessage } from "./http/error-message";
export { isTransientStatus, parseRetryAfter } from "@copypaste/client/http";
export { noteServerDate, serverNow } from "./http/server-clock";
export { backoffDelay } from "@copypaste/client/http";
export { isOwnerToken, randomOwnerToken } from "@copypaste/protocol/api";
export { appStorageKey } from "./storage/app-storage-key";
export { clipStorageKey, clipStorageKeyPrefix } from "./storage/clip-storage-key";
export { storedChoice } from "./storage/stored-choice";
export {
  INDEXED_DB_VERSION,
  indexedDbStore,
  type IndexedDbStoreName,
} from "./storage/indexed-db-store";
export { changeBetween } from "@copypaste/crdt/text-change";
export { mergeText, type TextMerge } from "./text/merge-text";
export { isRecord } from "./types/is-record";
