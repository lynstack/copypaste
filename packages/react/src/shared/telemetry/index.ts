// What the page tells the host's error tracker and analytics, with no clip name nor content.
export { reportedPath, reportedUrl } from "@copypaste/core/reported-url";
export {
  clientErrorReport,
  reportClientError,
  reportUncaughtErrors,
  setClientErrorReporter,
  type ClientErrorReport,
  type ClientErrorReporter,
  type ClientErrorSource,
} from "./client-errors";
