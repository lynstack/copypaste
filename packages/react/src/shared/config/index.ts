// The clip's limits are @copypaste/core's, which the server, the pages and the CLI share.
export * from "@copypaste/core/limits";
export * from "./site";
export { siteRoot } from "@copypaste/core/paths";
export {
  apiPath,
  clientConfig,
  pagePath,
  setClientConfig,
  type ClientConfig,
} from "./client-config";
