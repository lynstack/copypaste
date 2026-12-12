// What another app shares with the installed app: the worker that keeps it in this browser, and
// the shares waiting for the home page to put in a new clip.
export {
  SHARE_ERROR_PARAM,
  SHARE_ERRORS,
  SHARE_FIELDS,
  SHARE_MAX_BYTES,
  type ShareError,
} from "./shared-entry";
export {
  discardShares,
  registerShareWorker,
  shareText,
  waitingShares,
  type WaitingShare,
} from "./shared-inbox";
export { shareWorkerSource } from "./share-worker";
