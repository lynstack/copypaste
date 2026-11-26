export { ErrorPage } from "@copypaste/react/pages/error";
export { GlobalErrorPage } from "./global-error-page";
// What a host's `instrumentation-client.ts` sends the browser's errors on with.
export {
  reportUncaughtErrors,
  setClientErrorReporter,
  type ClientErrorReport,
  type ClientErrorReporter,
} from "@copypaste/react/shared/telemetry";
