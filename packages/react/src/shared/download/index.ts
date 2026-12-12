// Saving a file the page reads as a stream: through the download worker a host serves, so the
// browser shows the download from its first byte, or whole where there is no worker.
export { DOWNLOAD_WORKER_SOURCE } from "./download-worker";
export {
  NotSavedAsItArrives,
  saveAsItArrives,
  saveStream,
  savesAsItArrives,
  type StreamedFile,
} from "./stream-download";
