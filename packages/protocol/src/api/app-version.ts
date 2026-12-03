import * as v from "valibot";

/**
 * `GET /api/version`'s response: the deployment the server runs; null when the build has no name.
 */
export const AppVersion = v.object({ version: v.nullable(v.string()) });
export type AppVersion = v.InferOutput<typeof AppVersion>;
