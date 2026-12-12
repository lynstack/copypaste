import type { AppVersion } from "@copypaste/protocol/api";

/** `GET /api/version`'s response naming `version`, the deployment, of some release. */
export const appVersionResponse = (version: AppVersion["version"]) =>
  Response.json({ version, release: "1.2.3" } satisfies AppVersion);
