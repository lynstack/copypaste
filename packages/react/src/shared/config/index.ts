// The clip's limits are @copypaste/core's, which the server, the pages and the CLI share.
export * from "@copypaste/core/limits";
export * from "./site";
export {
  apiPath,
  clientConfig,
  pagePath,
  setClientConfig,
  siteRoot,
  type ClientConfig,
} from "./client-config";
