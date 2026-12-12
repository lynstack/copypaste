import * as v from "valibot";

/**
 * `GET /api/version`'s response: `version`, the deployment the server runs, null when the build
 * has no name; `release`, the release its code is at, such as `0.1.0` (`RELEASE`).
 */
export const AppVersion = v.object({ version: v.nullable(v.string()), release: v.string() });
export type AppVersion = v.InferOutput<typeof AppVersion>;
